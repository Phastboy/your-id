import assert from 'node:assert/strict'
import { test } from 'node:test'
import { loadConfig } from '../src/config'
import { createAppRegistry, validateAppMetadata } from '../src/app-metadata'
import { createRecoveryContext, readRecoveryContext, signInView } from '../src/sign-in-context'
import { expiredLinkPage, loginPage } from '../src/views'

const redirect = 'https://haven.example/auth/oidc/callback'
const enrollment = {
  client_id: 'haven-staging',
  client_secret: 'synthetic-secret',
  metadata_url: 'https://haven.example/.well-known/your-id-client',
}
const metadata = {
  version: 1,
  client_id: 'haven-staging',
  client_name: 'Haven',
  origin: 'https://haven.example',
  redirect_uris: [redirect],
  post_logout_redirect_uris: [],
  restart_url: 'https://haven.example/auth/oidc/start',
  grant_types: ['authorization_code'],
  response_types: ['code'],
  token_endpoint_auth_method: 'client_secret_basic',
}

function configWithEnrollments() {
  return loadConfig({
    DATABASE_URL: 'postgres://synthetic@localhost/test',
    ISSUER_COOKIE_KEYS: 'current-synthetic-key,previous-synthetic-key',
    OIDC_CLIENT_ENROLLMENTS_JSON: JSON.stringify([enrollment]),
  })
}

function registryFor(record: any = metadata, opts: { now?: () => number; refreshMs?: number; maxStaleMs?: number; fetchImpl?: typeof fetch } = {}) {
  const config = configWithEnrollments()
  let current = record
  const calls: string[] = []
  const fetchImpl = opts.fetchImpl ?? (async (url: string) => {
    calls.push(url)
    return new Response(JSON.stringify(current), { status: 200, headers: { 'content-type': 'application/json' } })
  }) as any
  const registry = createAppRegistry(config, { fetchImpl, now: opts.now, refreshMs: opts.refreshMs, maxStaleMs: opts.maxStaleMs, timeoutMs: 50 })
  return { config, registry, calls, set(next: any) { current = next } }
}

test('sign-in uses validated app-owned metadata and does not guess restart paths', async () => {
  const { config, registry } = registryFor()
  const client = await registry.resolveInteractionClient('haven-staging', redirect)
  const view = signInView(config, client)
  assert.deepEqual(view, { brandName: 'Your ID', appName: 'Haven', restartUrl: 'https://haven.example/auth/oidc/start' })
  assert.match(loginPage('fixture', view, false), /Continue to Haven/)
  assert.doesNotMatch(loginPage('fixture', view, false), /Continue with Google/)
  assert.match(loginPage('fixture', view, true, 'Enter your email'), /aria-describedby="email-note email-error" aria-invalid="true" autofocus/)
  assert.match(expiredLinkPage(view), /href="https:\/\/haven\.example\/auth\/oidc\/start"/)
  assert.doesNotMatch(expiredLinkPage(signInView(config)), /href="https?:/)
})

test('rejects redirect mismatches and metadata that claims another client', async () => {
  const { registry } = registryFor()
  await assert.rejects(() => registry.resolveInteractionClient('haven-staging', 'https://elsewhere.example/auth/oidc/callback'), /redirect URI .*not allowed/)
  assert.throws(() => validateAppMetadata({ ...metadata, client_id: 'other-app' }, enrollment as any), /client_id must match the enrolled client id/)
})

test('mail recovery context is tied to one interaction and validated client metadata', async () => {
  const { config, registry } = registryFor()
  const client = await registry.resolveInteractionClient('haven-staging', redirect)
  const recovery = createRecoveryContext(config, 'fixture-uid', { clientId: client.client_id, redirectUri: redirect })!
  const [payload, mac] = recovery.split('.') as [string, string]
  assert.deepEqual((await readRecoveryContext(config, registry, 'fixture-uid', recovery))?.client_id, 'haven-staging')
  assert.equal(await readRecoveryContext(config, registry, 'another-uid', recovery), undefined)
  assert.equal(await readRecoveryContext(config, registry, 'fixture-uid', payload + '.' + (mac[0] === 'A' ? 'B' : 'A') + mac.slice(1)), undefined)
})

test('rejects missing, null, blank, malformed, and unsupported metadata fields', () => {
  const cases: Array<[any, RegExp]> = [
    [{ ...metadata, client_name: '' }, /client_name must not be blank/],
    [{ ...metadata, client_name: null }, /client_name is required/],
    [(() => { const { restart_url, ...rest } = metadata as any; return rest })(), /restart_url is required/],
    [{ ...metadata, redirect_uris: [] }, /redirect_uris must contain at least 1/],
    [{ ...metadata, redirect_uris: ['not-a-url'] }, /redirect_uris\[0\] must be an absolute URL/],
    [{ ...metadata, redirect_uris: ['https://other.example/callback'] }, /redirect_uris\[0\] must use the enrolled app origin/],
    [{ ...metadata, restart_url: 'https://haven.example/auth/oidc/start#frag' }, /restart_url must not include a fragment/],
    [{ ...metadata, post_logout_redirect_uris: ['https://haven.example/logout', null] }, /post_logout_redirect_uris\[1\] is required/],
    [{ ...metadata, grant_types: ['implicit'] }, /grant_types\[0\] must be one of/],
    [{ ...metadata, response_types: ['token'] }, /response_types\[0\] must be one of/],
    [{ ...metadata, token_endpoint_auth_method: 'client_secret_jwt' }, /token_endpoint_auth_method must be one of/],
    [{ ...metadata, extra: true }, /extra is not supported/],
    [{ ...metadata, origin: 'https://haven.example/path' }, /origin must be a canonical origin/],
  ]
  for (const [record, pattern] of cases) {
    assert.throws(() => validateAppMetadata(record, enrollment as any), pattern)
  }
})

test('refreshes metadata and applies valid updates atomically; failed refresh keeps last valid record until expiry', async () => {
  let now = 0
  const fetches: string[] = []
  let current: any = metadata
  const config = configWithEnrollments()
  const registry = createAppRegistry(config, {
    now: () => now,
    refreshMs: 100,
    maxStaleMs: 300,
    timeoutMs: 50,
    fetchImpl: async () => {
      fetches.push(String(now))
      if (current === 'boom') return new Response('nope', { status: 500 })
      return new Response(JSON.stringify(current), { status: 200, headers: { 'content-type': 'application/json' } })
    },
  })

  const first = await registry.resolveInteractionClient('haven-staging', redirect)
  assert.equal(first.client_name, 'Haven')
  assert.equal(fetches.length, 1)

  now = 50
  await registry.resolveInteractionClient('haven-staging', redirect)
  assert.equal(fetches.length, 1) // fresh

  now = 150
  current = { ...metadata, client_name: 'Haven Prime', restart_url: 'https://haven.example/start' }
  const updated = await registry.resolveInteractionClient('haven-staging', redirect)
  assert.equal(updated.client_name, 'Haven Prime')
  assert.equal(updated.restart_url, 'https://haven.example/start')
  assert.equal(fetches.length, 2)

  // failed refresh keeps last valid record before stale limit
  now = 260
  current = 'boom'
  const stale = await registry.resolveInteractionClient('haven-staging', redirect)
  assert.equal(stale.client_name, 'Haven Prime')
  assert.equal(stale.restart_url, 'https://haven.example/start')

  // after max stale window, failure is explicit
  now = 500
  await assert.rejects(() => registry.resolveInteractionClient('haven-staging', redirect), /could not be retrieved/)
})

test('disabled enrollment stops working', async () => {
  const config = loadConfig({
    DATABASE_URL: 'postgres://synthetic@localhost/test',
    ISSUER_COOKIE_KEYS: 'current-synthetic-key,previous-synthetic-key',
    OIDC_CLIENT_ENROLLMENTS_JSON: JSON.stringify([{ ...enrollment, disabled: true }]),
  })
  const registry = createAppRegistry(config, { fetchImpl: (async () => { throw new Error('should not fetch') }) as any })
  await assert.rejects(() => registry.resolveInteractionClient('haven-staging', redirect), /disabled/)
})
