export type OidcClientEnrollment = {
  client_id: string
  client_secret: string
  metadata_url: string
  disabled?: boolean
}

export type OidcClientConfig = {
  client_id: string
  client_secret: string
  client_name: string
  origin: string
  redirect_uris: string[]
  post_logout_redirect_uris: string[]
  restart_url: string
  grant_types: string[]
  response_types: string[]
  token_endpoint_auth_method: 'client_secret_basic' | 'client_secret_post' | 'none'
}

export type IssuerConfig = {
  issuer: string
  port: number
  trustProxy: boolean
  databaseUrl: string
  brandName: string
  googleIssuer: string
  googleClientId?: string
  googleClientSecret?: string
  googleRedirectUri: string
  mailFile?: string
  smtpUrl?: string
  smtpFrom?: string
  cookieKeys: string[]
  jwksJson?: string
  enrollments: OidcClientEnrollment[]
  metadataTimeoutMs: number
  metadataRefreshMs: number
  metadataMaxStaleMs: number
  isProduction: boolean
}

function parseEnrollments(raw: string | undefined, isProduction: boolean): OidcClientEnrollment[] {
  if (raw === undefined || !raw.trim()) return []
  let parsed: unknown
  try {
    parsed = JSON.parse(raw)
  } catch {
    throw new Error('OIDC_CLIENT_ENROLLMENTS_JSON must be valid JSON')
  }
  if (!Array.isArray(parsed)) throw new Error('OIDC_CLIENT_ENROLLMENTS_JSON must be a JSON array')
  const seen = new Set<string>()
  return parsed.map((c, i) => {
    if (!c || typeof c !== 'object' || Array.isArray(c)) throw new Error(`OIDC_CLIENT_ENROLLMENTS_JSON[${i}] must be an object`)
    const obj = c as Record<string, unknown>
    const allowed = new Set(['client_id', 'client_secret', 'metadata_url', 'disabled'])
    for (const key of Object.keys(obj)) if (!allowed.has(key)) throw new Error(`OIDC_CLIENT_ENROLLMENTS_JSON[${i}].${key} is not supported`)
    const client_id = typeof obj.client_id === 'string' ? obj.client_id.trim() : ''
    const client_secret = typeof obj.client_secret === 'string' ? obj.client_secret : ''
    const metadata_url = typeof obj.metadata_url === 'string' ? obj.metadata_url.trim() : ''
    if (!client_id) throw new Error(`OIDC_CLIENT_ENROLLMENTS_JSON[${i}].client_id is required`)
    if (!client_secret) throw new Error(`OIDC_CLIENT_ENROLLMENTS_JSON[${i}].client_secret is required`)
    if (!metadata_url) throw new Error(`OIDC_CLIENT_ENROLLMENTS_JSON[${i}].metadata_url is required`)
    if (seen.has(client_id)) throw new Error(`OIDC_CLIENT_ENROLLMENTS_JSON[${i}].client_id duplicates ${client_id}`)
    seen.add(client_id)
    let url: URL
    try { url = new URL(metadata_url) } catch { throw new Error(`OIDC_CLIENT_ENROLLMENTS_JSON[${i}].metadata_url must be an absolute URL`) }
    if (url.protocol !== 'https:' && !(url.protocol === 'http:' && ['localhost', '127.0.0.1', '[::1]'].includes(url.hostname))) {
      throw new Error(`OIDC_CLIENT_ENROLLMENTS_JSON[${i}].metadata_url must use https`)
    }
    if (isProduction && url.protocol !== 'https:') throw new Error(`OIDC_CLIENT_ENROLLMENTS_JSON[${i}].metadata_url must use https in production`)
    if (obj.disabled !== undefined && typeof obj.disabled !== 'boolean') throw new Error(`OIDC_CLIENT_ENROLLMENTS_JSON[${i}].disabled must be a boolean`)
    return { client_id, client_secret, metadata_url: url.href, disabled: obj.disabled === true }
  })
}

function readPositiveInt(name: string, raw: string | undefined, fallback: number) {
  if (raw === undefined || raw.trim() === '') return fallback
  const n = Number(raw)
  if (!Number.isInteger(n) || n <= 0) throw new Error(`${name} must be a positive integer`)
  return n
}

export function loadConfig(env: Record<string, string | undefined> = process.env): IssuerConfig {
  const isProduction = env.NODE_ENV === 'production'
  const issuer = env.ISSUER_URL ?? 'http://localhost:3000'
  const cookieKeys = (env.ISSUER_COOKIE_KEYS ?? '').split(',').map(s => s.trim()).filter(Boolean)
  if (cookieKeys.length === 0) {
    if (isProduction) throw new Error('ISSUER_COOKIE_KEYS is required in production')
    cookieKeys.push('dev-cookie-key-1', 'dev-cookie-key-2')
  }
  if (isProduction && cookieKeys.some(k => k.startsWith('dev-cookie-key'))) {
    throw new Error('Development cookie keys are not allowed in production')
  }
  const databaseUrl = env.DATABASE_URL ?? env.ISSUER_DATABASE_URL ?? ''
  if (!databaseUrl) throw new Error('DATABASE_URL is required')

  if (env.OIDC_CLIENTS_JSON?.trim()) {
    throw new Error('OIDC_CLIENTS_JSON is no longer supported. Configure OIDC_CLIENT_ENROLLMENTS_JSON with trusted app metadata URLs and keep client secrets in the secret store.')
  }
  const enrollments = parseEnrollments(env.OIDC_CLIENT_ENROLLMENTS_JSON, isProduction)
  if (isProduction && enrollments.length === 0) throw new Error('OIDC_CLIENT_ENROLLMENTS_JSON is required in production')

  const metadataTimeoutMs = readPositiveInt('OIDC_METADATA_TIMEOUT_MS', env.OIDC_METADATA_TIMEOUT_MS, 5000)
  const metadataRefreshMs = readPositiveInt('OIDC_METADATA_REFRESH_MS', env.OIDC_METADATA_REFRESH_MS, 60_000)
  const metadataMaxStaleMs = readPositiveInt('OIDC_METADATA_MAX_STALE_MS', env.OIDC_METADATA_MAX_STALE_MS, 300_000)
  if (metadataMaxStaleMs < metadataRefreshMs) throw new Error('OIDC_METADATA_MAX_STALE_MS must be greater than or equal to OIDC_METADATA_REFRESH_MS')

  const jwksJson = env.ISSUER_JWKS_JSON?.trim() || undefined
  if (isProduction && !jwksJson) throw new Error('ISSUER_JWKS_JSON is required in production')

  return {
    issuer,
    port: Number(env.PORT ?? env.ISSUER_PORT ?? 3000),
    trustProxy: env.TRUST_PROXY === 'true',
    databaseUrl,
    brandName: env.AUTH_BRAND_NAME?.trim() || 'Your ID',
    googleIssuer: env.GOOGLE_ISSUER?.trim() || 'https://accounts.google.com',
    googleClientId: env.GOOGLE_CLIENT_ID?.trim() || undefined,
    googleClientSecret: env.GOOGLE_CLIENT_SECRET?.trim() || undefined,
    googleRedirectUri: env.GOOGLE_REDIRECT_URI?.trim() || `${issuer}/interaction/google/callback`,
    mailFile: env.MAIL_FILE?.trim() || env.ISSUER_MAIL_FILE?.trim() || undefined,
    smtpUrl: env.SMTP_URL?.trim() || env.ISSUER_SMTP_URL?.trim() || undefined,
    smtpFrom: env.SMTP_FROM?.trim() || env.ISSUER_SMTP_FROM?.trim() || undefined,
    cookieKeys,
    jwksJson,
    enrollments,
    metadataTimeoutMs,
    metadataRefreshMs,
    metadataMaxStaleMs,
    isProduction,
  }
}
