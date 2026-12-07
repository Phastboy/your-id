import assert from 'node:assert/strict'
import { test } from 'node:test'
import { loadConfig } from '../src/config'
import { clientForInteraction, createRecoveryContext, readRecoveryContext, signInView } from '../src/sign-in-context'
import { expiredLinkPage, loginPage } from '../src/views'

const redirect = 'https://haven.example/auth/oidc/callback'
const config = loadConfig({
  DATABASE_URL: 'postgres://synthetic@localhost/test',
  ISSUER_COOKIE_KEYS: 'current-synthetic-key,previous-synthetic-key',
  OIDC_CLIENTS_JSON: JSON.stringify([
    { client_id: 'haven-staging', client_secret: 'synthetic', redirect_uris: [redirect] },
    { client_id: 'custom-app', client_name: 'Private Workspace', client_secret: 'synthetic',
      redirect_uris: ['https://workspace.example/callback'] },
  ]),
})
const params = { client_id: 'haven-staging', redirect_uri: redirect }

test('the handoff names a registered app and restarts through its own origin', () => {
  const client = clientForInteraction(config, params)
  const view = signInView(config, client)
  assert.deepEqual(view, { brandName: 'Your ID', appName: 'Haven', restartUrl: 'https://haven.example/auth/oidc/start' })
  assert.equal(clientForInteraction(config, { ...params, redirect_uri: 'https://elsewhere.example/auth/oidc/callback' }), undefined)
  assert.match(loginPage('fixture', view, false), /Continue to Haven/)
  assert.doesNotMatch(loginPage('fixture', view, false), /Continue with Google/)
  assert.match(loginPage('fixture', view, true, 'Enter your email'), /aria-describedby="email-note email-error" aria-invalid="true" autofocus/)
  assert.match(expiredLinkPage(view), /href="https:\/\/haven\.example\/auth\/oidc\/start"/)
  assert.doesNotMatch(expiredLinkPage(signInView(config)), /href="https?:/)
})

test('mail recovery context is tied to one interaction and registered client', () => {
  const client = clientForInteraction(config, params)
  const recovery = createRecoveryContext(config, 'fixture-uid', client)!
  const [payload, mac] = recovery.split('.') as [string, string]
  assert.deepEqual(readRecoveryContext(config, 'fixture-uid', recovery), client)
  assert.equal(readRecoveryContext(config, 'another-uid', recovery), undefined)
  assert.equal(readRecoveryContext(config, 'fixture-uid', payload + '.' + (mac[0] === 'A' ? 'B' : 'A') + mac.slice(1)), undefined)
  assert.equal(readRecoveryContext({ ...config, clients: [] }, 'fixture-uid', recovery), undefined)
  assert.deepEqual(readRecoveryContext({ ...config, cookieKeys: ['future-key', ...config.cookieKeys] }, 'fixture-uid', recovery), client)
})
