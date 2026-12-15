import type { IssuerConfig, OidcClientConfig, OidcClientEnrollment } from './config'

export type AppMetadataRecord = {
  version: 1
  client_id: string
  client_name: string
  origin: string
  redirect_uris: string[]
  post_logout_redirect_uris: string[]
  restart_url: string
  grant_types: string[]
  response_types: string[]
  token_endpoint_auth_method: 'client_secret_basic' | 'client_secret_post' | 'none'
}

type CacheEntry = { record: OidcClientConfig; fetchedAt: number; freshUntil: number; staleUntil: number }

type RegistryOptions = {
  timeoutMs: number
  refreshMs: number
  maxStaleMs: number
  fetchImpl?: typeof fetch
  now?: () => number
}

const allowedAuthMethods = new Set(['client_secret_basic', 'client_secret_post', 'none'])
const allowedGrantTypes = new Set(['authorization_code', 'refresh_token'])
const allowedResponseTypes = new Set(['code'])

function fail(clientId: string, field: string, message: string): never {
  throw new Error(`App metadata for ${clientId} is invalid: ${field} ${message}`)
}

function expectObject(raw: unknown, clientId: string): Record<string, unknown> {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) fail(clientId, 'record', 'must be a JSON object')
  return raw as Record<string, unknown>
}

function expectString(obj: Record<string, unknown>, field: string, clientId: string): string {
  const value = obj[field]
  if (value === undefined || value === null) fail(clientId, field, 'is required')
  if (typeof value !== 'string') fail(clientId, field, 'must be a string')
  const trimmed = value.trim()
  if (!trimmed) fail(clientId, field, 'must not be blank')
  return trimmed
}

function expectExactString(obj: Record<string, unknown>, field: string, clientId: string): string {
  const value = obj[field]
  if (value === undefined || value === null) fail(clientId, field, 'is required')
  if (typeof value !== 'string') fail(clientId, field, 'must be a string')
  if (value.trim() === '') fail(clientId, field, 'must not be blank')
  return value
}

function expectStringArray(obj: Record<string, unknown>, field: string, clientId: string, opts: { min?: number }): string[] {
  const value = obj[field]
  if (value === undefined || value === null) fail(clientId, field, 'is required')
  if (!Array.isArray(value)) fail(clientId, field, 'must be an array')
  if ((opts.min ?? 0) > 0 && value.length < (opts.min ?? 0)) fail(clientId, field, `must contain at least ${opts.min} item(s)`)
  return value.map((item, i) => {
    if (item === undefined || item === null) fail(clientId, `${field}[${i}]`, 'is required')
    if (typeof item !== 'string') fail(clientId, `${field}[${i}]`, 'must be a string')
    if (item.trim() === '') fail(clientId, `${field}[${i}]`, 'must not be blank')
    return item
  })
}

function parseAbsoluteUrl(value: string, clientId: string, field: string): URL {
  let url: URL
  try { url = new URL(value) } catch { fail(clientId, field, 'must be an absolute URL') }
  if (url.protocol !== 'https:' && url.protocol !== 'http:') fail(clientId, field, 'must use http or https')
  if (url.username || url.password) fail(clientId, field, 'must not include credentials')
  if (url.hash) fail(clientId, field, 'must not include a fragment')
  return url
}

function expectOrigin(value: string, clientId: string, field: string): string {
  const url = parseAbsoluteUrl(value, clientId, field)
  if (url.pathname !== '/' || url.search || url.hash) fail(clientId, field, 'must be a canonical origin with no path, query, or fragment')
  return url.origin
}

function sameOrigin(url: URL, origin: string, clientId: string, field: string) {
  if (url.origin !== origin) fail(clientId, field, `must use the enrolled app origin ${origin}`)
}

function expectExactUrl(value: string, clientId: string, field: string, origin: string): string {
  const url = parseAbsoluteUrl(value, clientId, field)
  sameOrigin(url, origin, clientId, field)
  return url.href
}

export function validateAppMetadata(raw: unknown, enrollment: OidcClientEnrollment): OidcClientConfig {
  const clientId = enrollment.client_id
  const obj = expectObject(raw, clientId)
  const allowed = new Set(['version', 'client_id', 'client_name', 'origin', 'redirect_uris', 'post_logout_redirect_uris', 'restart_url', 'grant_types', 'response_types', 'token_endpoint_auth_method'])
  for (const key of Object.keys(obj)) if (!allowed.has(key)) fail(clientId, key, 'is not supported')

  const version = obj.version
  if (version !== 1) fail(clientId, 'version', 'must be 1')

  const recordClientId = expectExactString(obj, 'client_id', clientId)
  if (recordClientId !== enrollment.client_id) fail(clientId, 'client_id', `must match the enrolled client id ${enrollment.client_id}`)

  const client_name = expectString(obj, 'client_name', clientId)
  const origin = expectOrigin(expectExactString(obj, 'origin', clientId), clientId, 'origin')

  const redirect_uris = expectStringArray(obj, 'redirect_uris', clientId, { min: 1 }).map((v, i) => expectExactUrl(v, clientId, `redirect_uris[${i}]`, origin))
  const post_logout_redirect_uris = expectStringArray(obj, 'post_logout_redirect_uris', clientId, {}).map((v, i) => expectExactUrl(v, clientId, `post_logout_redirect_uris[${i}]`, origin))
  const restart_url = expectExactUrl(expectExactString(obj, 'restart_url', clientId), clientId, 'restart_url', origin)

  const grant_types = expectStringArray(obj, 'grant_types', clientId, { min: 1 })
  for (const [i, grant] of grant_types.entries()) if (!allowedGrantTypes.has(grant)) fail(clientId, `grant_types[${i}]`, `must be one of: ${[...allowedGrantTypes].join(', ')}`)
  if (!grant_types.includes('authorization_code')) fail(clientId, 'grant_types', 'must include authorization_code')

  const response_types = expectStringArray(obj, 'response_types', clientId, { min: 1 })
  for (const [i, rt] of response_types.entries()) if (!allowedResponseTypes.has(rt)) fail(clientId, `response_types[${i}]`, `must be one of: ${[...allowedResponseTypes].join(', ')}`)

  const token_endpoint_auth_method = expectExactString(obj, 'token_endpoint_auth_method', clientId)
  if (!allowedAuthMethods.has(token_endpoint_auth_method)) fail(clientId, 'token_endpoint_auth_method', `must be one of: ${[...allowedAuthMethods].join(', ')}`)

  return {
    client_id: recordClientId,
    client_secret: enrollment.client_secret,
    client_name,
    origin,
    redirect_uris,
    post_logout_redirect_uris,
    restart_url,
    grant_types,
    response_types,
    token_endpoint_auth_method: token_endpoint_auth_method as OidcClientConfig['token_endpoint_auth_method'],
  }
}

async function fetchMetadata(enrollment: OidcClientEnrollment, timeoutMs: number, fetchImpl: typeof fetch): Promise<unknown> {
  const response = await fetchImpl(enrollment.metadata_url, {
    method: 'GET',
    redirect: 'error',
    signal: AbortSignal.timeout(timeoutMs),
    headers: { accept: 'application/json' },
  }).catch((err: Error) => {
    throw new Error(`App metadata for ${enrollment.client_id} could not be retrieved from ${enrollment.metadata_url}: ${err.name === 'TimeoutError' ? `timed out after ${timeoutMs}ms` : err.message}`)
  })
  if (!response.ok) throw new Error(`App metadata for ${enrollment.client_id} could not be retrieved from ${enrollment.metadata_url}: HTTP ${response.status}`)
  const contentType = response.headers.get('content-type') ?? ''
  if (!contentType.toLowerCase().includes('json')) throw new Error(`App metadata for ${enrollment.client_id} could not be retrieved from ${enrollment.metadata_url}: response content-type must be JSON`)
  try {
    return await response.json()
  } catch {
    throw new Error(`App metadata for ${enrollment.client_id} could not be retrieved from ${enrollment.metadata_url}: response body was not valid JSON`)
  }
}

export function createAppRegistry(config: Pick<IssuerConfig, 'enrollments' | 'metadataTimeoutMs' | 'metadataRefreshMs' | 'metadataMaxStaleMs'>, options: Partial<RegistryOptions> = {}) {
  const timeoutMs = options.timeoutMs ?? config.metadataTimeoutMs
  const refreshMs = options.refreshMs ?? config.metadataRefreshMs
  const maxStaleMs = options.maxStaleMs ?? config.metadataMaxStaleMs
  const fetchImpl = options.fetchImpl ?? fetch
  const now = options.now ?? (() => Date.now())
  const cache = new Map<string, CacheEntry>()
  const inflight = new Map<string, Promise<OidcClientConfig>>()
  const byId = new Map(config.enrollments.map(e => [e.client_id, e]))

  async function refresh(enrollment: OidcClientEnrollment): Promise<OidcClientConfig> {
    const raw = await fetchMetadata(enrollment, timeoutMs, fetchImpl)
    const record = validateAppMetadata(raw, enrollment)
    const t = now()
    cache.set(enrollment.client_id, { record, fetchedAt: t, freshUntil: t + refreshMs, staleUntil: t + maxStaleMs })
    return record
  }

  async function get(clientId: string): Promise<OidcClientConfig | undefined> {
    const enrollment = byId.get(clientId)
    if (!enrollment || enrollment.disabled) return undefined
    const entry = cache.get(clientId)
    const t = now()
    if (entry && t < entry.freshUntil) return entry.record
    const pending = inflight.get(clientId) ?? refresh(enrollment).finally(() => inflight.delete(clientId))
    if (!inflight.has(clientId)) inflight.set(clientId, pending)
    try {
      return await pending
    } catch (err) {
      if (entry && t < entry.staleUntil) return entry.record
      throw err
    }
  }

  async function getRequired(clientId: string): Promise<OidcClientConfig> {
    const enrollment = byId.get(clientId)
    if (!enrollment) throw new Error(`No enrolled app is configured for client_id ${clientId}`)
    if (enrollment.disabled) throw new Error(`The enrolled app ${clientId} is disabled`)
    const record = await get(clientId)
    if (!record) throw new Error(`The enrolled app ${clientId} is not available`)
    return record
  }

  async function resolveInteractionClient(clientId: unknown, redirectUri: unknown): Promise<OidcClientConfig> {
    if (typeof clientId !== 'string' || clientId.trim() === '') throw new Error('The sign-in request did not identify an app')
    if (typeof redirectUri !== 'string' || redirectUri.trim() === '') throw new Error(`The sign-in request for ${clientId} did not include a redirect URI`)
    const record = await getRequired(clientId)
    if (!record.redirect_uris.includes(redirectUri)) {
      throw new Error(`The redirect URI for ${clientId} is not allowed by the app metadata`)
    }
    return record
  }

  async function resolveInteractionClientIfEnrolled(clientId: unknown, redirectUri: unknown): Promise<OidcClientConfig | undefined> {
    if (typeof clientId !== 'string' || !byId.has(clientId)) return undefined
    return resolveInteractionClient(clientId, redirectUri)
  }

  function listEnrollments() {
    return [...config.enrollments]
  }

  return { get, getRequired, resolveInteractionClient, resolveInteractionClientIfEnrolled, listEnrollments, validateAppMetadata }
}

export type AppRegistry = ReturnType<typeof createAppRegistry>
