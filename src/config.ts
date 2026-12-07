export type OidcClientConfig = {
  client_id: string
  client_secret: string
  client_name?: string
  redirect_uris: string[]
  post_logout_redirect_uris?: string[]
  grant_types?: string[]
  response_types?: string[]
  token_endpoint_auth_method?: 'client_secret_basic' | 'client_secret_post' | 'none'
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
  clients: OidcClientConfig[]
  isProduction: boolean
}

function parseClients(raw: string | undefined): OidcClientConfig[] {
  if (!raw?.trim()) return []
  let parsed: unknown
  try {
    parsed = JSON.parse(raw)
  } catch {
    throw new Error('OIDC_CLIENTS_JSON must be valid JSON')
  }
  if (!Array.isArray(parsed)) throw new Error('OIDC_CLIENTS_JSON must be a JSON array')
  return parsed.map((c, i) => {
    if (!c || typeof c !== 'object') throw new Error(`OIDC_CLIENTS_JSON[${i}] must be an object`)
    const obj = c as Record<string, unknown>
    const client_id = String(obj.client_id ?? '')
    const client_secret = String(obj.client_secret ?? '')
    const redirect_uris = Array.isArray(obj.redirect_uris) ? obj.redirect_uris.map(String) : []
    if (!client_id) throw new Error(`OIDC_CLIENTS_JSON[${i}].client_id is required`)
    if (!client_secret) throw new Error(`OIDC_CLIENTS_JSON[${i}].client_secret is required`)
    if (redirect_uris.length === 0) throw new Error(`OIDC_CLIENTS_JSON[${i}].redirect_uris is required`)
    return {
      client_id,
      client_secret,
      client_name: typeof obj.client_name === 'string' ? obj.client_name.trim() || undefined : undefined,
      redirect_uris,
      post_logout_redirect_uris: Array.isArray(obj.post_logout_redirect_uris) ? obj.post_logout_redirect_uris.map(String) : undefined,
      grant_types: Array.isArray(obj.grant_types) ? obj.grant_types.map(String) : ['authorization_code'],
      response_types: Array.isArray(obj.response_types) ? obj.response_types.map(String) : ['code'],
      token_endpoint_auth_method: (obj.token_endpoint_auth_method as OidcClientConfig['token_endpoint_auth_method']) ?? 'client_secret_basic',
    }
  })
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

  const clients = parseClients(env.OIDC_CLIENTS_JSON)
  if (isProduction && clients.length === 0) throw new Error('OIDC_CLIENTS_JSON is required in production')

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
    clients,
    isProduction,
  }
}
