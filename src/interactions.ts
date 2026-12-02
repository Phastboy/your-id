import type { SQL } from 'bun'
import type express from 'express'
import {
  allowInsecureRequests, authorizationCodeGrant, buildAuthorizationUrl, calculatePKCECodeChallenge,
  discovery, randomNonce, randomPKCECodeVerifier, randomState,
} from 'openid-client'
import type { default as Provider } from 'oidc-provider'
import { randomToken, sha256 } from './tokens'
import { checkEmailPage, confirmEmailPage, errorPage, expiredLinkPage, loginPage } from './views'
import type { IssuerStore } from './store'
import type { IssuerConfig } from './config'

const googleClients = new Map<string, Promise<any>>()
function googleClient(config: IssuerConfig) {
  const issuer = config.googleIssuer ?? 'https://accounts.google.com'
  let p = googleClients.get(issuer)
  if (!p) {
    const insecure = issuer.startsWith('http://')
    p = discovery(new URL(issuer), config.googleClientId!, config.googleClientSecret!, undefined,
      insecure ? { execute: [allowInsecureRequests] } : undefined)
    googleClients.set(issuer, p)
    p.catch(() => googleClients.delete(issuer))
  }
  return p
}

export function registerInteractions(
  app: express.Express,
  provider: Provider,
  db: SQL,
  store: IssuerStore,
  sendMail: (to: string, subject: string, text: string, link: string) => Promise<void>,
  config: IssuerConfig,
) {
  app.get('/interaction/:uid', async (req, res, next) => {
    try {
      const token = String(req.query.token ?? '')
      if (token) {
        const pending = await store.peekMagicLink(sha256(token))
        if (pending && pending.interactionUid === req.params.uid) return res.type('html').send(confirmEmailPage(token, req.params.uid))
        return res.status(400).type('html').send(expiredLinkPage())
      }
      const { uid, prompt, params } = await provider.interactionDetails(req, res)
      if (prompt.name === 'login') {
        const googleEnabled = Boolean(config.googleClientId && config.googleClientSecret)
        return res.type('html').send(loginPage(uid, config.brandName, googleEnabled))
      }
      const grantId = (await provider.interactionDetails(req, res)).grantId
      let grant
      if (grantId) {
        grant = await provider.Grant.find(grantId)
      }
      if (!grant) {
        grant = new (provider.Grant as any)({ accountId: (await provider.interactionDetails(req, res)).session?.accountId, clientId: params.client_id as string })
      }
      if ((prompt.details as any).missingOIDCScope) grant.addOIDCScope((prompt.details as any).missingOIDCScope.join(' '))
      if ((prompt.details as any).missingOIDCClaims) grant.addOIDCClaims((prompt.details as any).missingOIDCClaims)
      await grant.save()
      await provider.interactionFinished(req, res, { consent: { grantId: (grant as any).jti } }, { mergeWithLastSubmission: true })
    } catch (err) { next(err) }
  })

  app.post('/interaction/:uid/email', async (req, res, next) => {
    try {
      const { uid } = await provider.interactionDetails(req, res)
      const email = String(req.body?.email ?? '').trim().toLowerCase()
      const googleEnabled = Boolean(config.googleClientId && config.googleClientSecret)
      if (!email || !email.includes('@')) return res.status(400).type('html').send(loginPage(uid, config.brandName, googleEnabled, 'Enter a valid email address.', email))
      const token = randomToken(32)
      const expiresAt = new Date(Date.now() + 15 * 60 * 1000)
      await store.createMagicLink(email, sha256(token), uid, expiresAt)
      const verifyUrl = new URL(`/interaction/${encodeURIComponent(uid)}`, config.issuer)
      verifyUrl.searchParams.set('token', token)
      await sendMail(email, `Sign in to ${config.brandName}`, `Sign in: ${verifyUrl.href}`, verifyUrl.href)
      return res.type('html').send(checkEmailPage(email))
    } catch (err) { next(err) }
  })

  app.post('/interaction/:uid/email/confirm', async (req, res, next) => {
    try {
      const { uid } = await provider.interactionDetails(req, res)
      const token = String(req.body?.token ?? '')
      if (!token) return res.status(400).type('html').send(expiredLinkPage())
      const consumed = await store.consumeMagicLink(sha256(token))
      if (!consumed || consumed.interactionUid !== uid) return res.status(400).type('html').send(expiredLinkPage())
      const user = await store.ensureVerified(consumed.email)
      try {
        await provider.interactionFinished(req, res, { login: { accountId: user.id } }, { mergeWithLastSubmission: false })
      } catch (err) {
        console.error('email interactionFinished failed', err)
        return res.status(400).type('html').send(errorPage('Sign-in could not be completed', 'Open the sign-in link in the same browser where you started sign-in, then try again.'))
      }
    } catch (err) { next(err) }
  })

  app.get('/interaction/:uid/google', async (req, res, next) => {
    try {
      const { uid } = await provider.interactionDetails(req, res)
      if (!config.googleClientId || !config.googleClientSecret) return res.status(503).type('html').send(errorPage('Google sign-in unavailable', 'Google sign-in is not configured for this issuer.'))
      const client = await googleClient(config)
      const state = randomState()
      const nonce = randomNonce()
      const verifier = randomPKCECodeVerifier()
      const codeChallenge = await calculatePKCECodeChallenge(verifier)
      await db`INSERT INTO issuer.google_pending (state, interaction_uid, verifier, nonce, expires_at) VALUES (${state}, ${uid}, ${verifier}, ${nonce}, ${new Date(Date.now() + 10 * 60 * 1000)})`
      const url = buildAuthorizationUrl(client, {
        redirect_uri: config.googleRedirectUri,
        scope: 'openid email profile',
        state, nonce, code_challenge: codeChallenge, code_challenge_method: 'S256',
      })
      return res.redirect(url.href)
    } catch (err) { next(err) }
  })

  app.get('/interaction/google/callback', async (req, res, next) => {
    try {
      const state = String(req.query.state ?? '')
      const code = String(req.query.code ?? '')
      if (!state || !code) return res.status(400).type('html').send(errorPage('Google sign-in failed', 'Missing Google response. Start again from your app.'))
      const [pending] = await db<{ interaction_uid: string; verifier: string; nonce: string }[]>`
        DELETE FROM issuer.google_pending WHERE state = ${state} AND expires_at > now()
        RETURNING interaction_uid, verifier, nonce`
      if (!pending) return res.status(400).type('html').send(errorPage('Google sign-in failed', 'Sign-in attempt expired. Start again from your app.'))

      let claims: any
      try {
        const client = await googleClient(config)
        const tokens = await authorizationCodeGrant(client, new URL(req.url!, config.issuer), {
          pkceCodeVerifier: pending.verifier, expectedState: state, expectedNonce: pending.nonce,
          idTokenExpected: true,
        }, { redirect_uri: config.googleRedirectUri })
        claims = tokens.claims() as any
      } catch {
        return res.status(400).type('html').send(errorPage('Google sign-in failed', 'Google response could not be verified.'))
      }
      if (claims.email_verified !== true || typeof claims.email !== 'string' || typeof claims.sub !== 'string') {
        return res.status(400).type('html').send(errorPage('Google sign-in failed', 'Google account email must be verified.'))
      }
      const email = claims.email.toLowerCase()
      const byGoogle = await store.findGoogleLink(claims.sub)
      let user
      if (byGoogle) {
        user = await store.findUserById(byGoogle.userId)
      }
      if (!user) {
        user = await store.ensureVerified(email)
        await store.linkGoogle(user.id, claims.sub, email)
      }
      try {
        await provider.interactionFinished(req, res, { login: { accountId: user!.id } }, { mergeWithLastSubmission: false })
      } catch (err) {
        console.error('google interactionFinished failed', err)
        return res.status(400).type('html').send(errorPage('Sign-in could not be completed', 'Open sign-in in the same browser where you started, then try again.'))
      }
    } catch (err) { next(err) }
  })
}
