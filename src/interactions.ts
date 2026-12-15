import type { Sql } from 'postgres'
import {
  allowInsecureRequests, authorizationCodeGrant, buildAuthorizationUrl, calculatePKCECodeChallenge,
  discovery, randomNonce, randomPKCECodeVerifier, randomState,
} from 'openid-client'
import type { default as Provider } from 'oidc-provider'
import { randomToken, sha256 } from './tokens'
import { checkEmailPage, confirmEmailPage, errorPage, expiredLinkPage, loginPage } from './views'
import { toNodeRequest, createNodeResponse } from './node-http-bridge'
import type { IssuerStore } from './store'
import type { IssuerConfig } from './config'
import type { AppRegistry } from './app-metadata'
import { createRecoveryContext, readRecoveryContext, signInView } from './sign-in-context'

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

async function formBody(request: Request) {
  const text = await request.text()
  return new URLSearchParams(text)
}

function html(content: string, status = 200) {
  return new Response(content, { status, headers: {
    'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store', 'referrer-policy': 'no-referrer',
  } })
}

function message(err: unknown) {
  return err instanceof Error ? err.message : 'The app sign-in configuration could not be loaded.'
}

export function registerInteractions(
  app: any,
  provider: Provider,
  db: Sql,
  store: IssuerStore,
  sendMail: (to: string, subject: string, text: string, link: string) => Promise<void>,
  config: IssuerConfig,
  registry: AppRegistry,
) {
  const defaultView = signInView(config)

  async function resolveClient(params: Record<string, unknown>) {
    return registry.resolveInteractionClient(params.client_id, params.redirect_uri)
  }

  async function recoveryView(uid: string, context: string) {
    return signInView(config, await readRecoveryContext(config, registry, uid, context))
  }

  app.get('/interaction/:uid', async ({ params, query, request }: any) => {
    const token = String((query as any).token ?? '')
    if (token) {
      const context = String(query.context ?? '')
      const view = await recoveryView(params.uid, context)
      const pending = await store.peekMagicLink(sha256(token))
      if (pending && pending.interactionUid === params.uid) return html(confirmEmailPage(token, params.uid, view, context))
      return html(expiredLinkPage(view), 400)
    }

    const req = await toNodeRequest(request)
    const { res, done } = createNodeResponse()
    const details = await provider.interactionDetails(req, res).catch(() => null)
    if (!details) return html(errorPage('Sign-in session expired', 'Start sign-in again from your app.', defaultView), 400)
    const { uid, prompt, params: oidcParams } = details

    if (prompt.name === 'login') {
      let client
      try {
        client = await resolveClient(oidcParams)
      } catch (err) {
        console.error('sign-in metadata resolution failed', err)
        return html(errorPage('Sign-in is unavailable', message(err), defaultView), 503)
      }
      const googleEnabled = Boolean(config.googleClientId && config.googleClientSecret)
      return html(loginPage(uid, signInView(config, client), googleEnabled))
    }

    const grantId = details.grantId
    let grant
    if (grantId) grant = await provider.Grant.find(grantId)
    if (!grant) {
      grant = new (provider.Grant as any)({ accountId: details.session?.accountId, clientId: oidcParams.client_id as string })
    }
    if ((prompt.details as any).missingOIDCScope) grant.addOIDCScope((prompt.details as any).missingOIDCScope.join(' '))
    if ((prompt.details as any).missingOIDCClaims) grant.addOIDCClaims((prompt.details as any).missingOIDCClaims)
    await grant.save()
    await provider.interactionFinished(req, res, { consent: { grantId: (grant as any).jti } }, { mergeWithLastSubmission: true })
    return done
  })

  app.post('/interaction/:uid/email', async ({ params, request }: any) => {
    const req = await toNodeRequest(request.clone())
    const { res, done } = createNodeResponse()
    const details = await provider.interactionDetails(req, res).catch(() => null)
    if (!details) return html(errorPage('Sign-in session expired', 'Start sign-in again from your app.', defaultView), 400)
    const { uid } = details
    let client
    try {
      client = await resolveClient(details.params)
    } catch (err) {
      console.error('sign-in metadata resolution failed', err)
      return html(errorPage('Sign-in is unavailable', message(err), defaultView), 503)
    }
    const view = signInView(config, client)
    const form = await formBody(request)
    const email = String(form.get('email') ?? '').trim().toLowerCase()
    const googleEnabled = Boolean(config.googleClientId && config.googleClientSecret)
    if (!email || !email.includes('@')) return html(loginPage(uid, view, googleEnabled, 'Enter a valid email address.', email), 400)

    const token = randomToken(32)
    const expiresAt = new Date(Date.now() + 15 * 60 * 1000)
    await store.createMagicLink(email, sha256(token), uid, expiresAt)
    const verifyUrl = new URL(`/interaction/${encodeURIComponent(uid)}`, config.issuer)
    verifyUrl.searchParams.set('token', token)
    const recovery = createRecoveryContext(config, uid, { clientId: client.client_id, redirectUri: details.params.redirect_uri as string })
    if (recovery) verifyUrl.searchParams.set('context', recovery)
    await sendMail(email, `Sign in to ${config.brandName}`, `Sign in: ${verifyUrl.href}`, verifyUrl.href)
    return html(checkEmailPage(email, view))
  }, { parse: 'none' })

  app.post('/interaction/:uid/email/confirm', async ({ params, request }: any) => {
    const req = await toNodeRequest(request.clone())
    const { res, done } = createNodeResponse()
    const details = await provider.interactionDetails(req, res).catch(() => null)
    const form = await formBody(request)
    const recoveryContext = String(form.get('context') ?? '')
    let view = defaultView
    if (details) {
      try { view = signInView(config, await resolveClient(details.params)) }
      catch { view = defaultView }
    } else {
      view = await recoveryView(params.uid, recoveryContext)
    }
    if (!details) return html(errorPage('Sign-in session expired', 'Start sign-in again from your app.', view), 400)
    const { uid } = details
    const token = String(form.get('token') ?? '')
    if (!token) return html(expiredLinkPage(view), 400)
    const consumed = await store.consumeMagicLink(sha256(token))
    if (!consumed || consumed.interactionUid !== uid) return html(expiredLinkPage(view), 400)
    const user = await store.ensureVerified(consumed.email)
    try {
      await provider.interactionFinished(req, res, { login: { accountId: user.id } }, { mergeWithLastSubmission: false })
      return done
    } catch (err) {
      console.error('email interactionFinished failed', err)
      return html(errorPage('Sign-in could not be completed', 'Open the sign-in link in the same browser where you started sign-in, then try again.', view), 400)
    }
  }, { parse: 'none' })

  app.get('/interaction/:uid/google', async ({ params, request }: any) => {
    const req = await toNodeRequest(request)
    const { res } = createNodeResponse()
    const details = await provider.interactionDetails(req, res).catch(() => null)
    if (!details) return html(errorPage('Sign-in session expired', 'Start sign-in again from your app.', defaultView), 400)
    const { uid } = details
    let client
    try {
      client = await resolveClient(details.params)
    } catch (err) {
      console.error('sign-in metadata resolution failed', err)
      return html(errorPage('Sign-in is unavailable', message(err), defaultView), 503)
    }
    if (!config.googleClientId || !config.googleClientSecret) return html(errorPage('Google sign-in unavailable', 'Google sign-in is unavailable. Use an email link instead.', signInView(config, client)), 503)
    const oidcClient = await googleClient(config)
    const state = randomState()
    const nonce = randomNonce()
    const verifier = randomPKCECodeVerifier()
    const codeChallenge = await calculatePKCECodeChallenge(verifier)
    await db`INSERT INTO issuer.google_pending (state, interaction_uid, verifier, nonce, expires_at) VALUES (${state}, ${uid}, ${verifier}, ${nonce}, ${new Date(Date.now() + 10 * 60 * 1000)})`
    const url = buildAuthorizationUrl(oidcClient, {
      redirect_uri: config.googleRedirectUri,
      scope: 'openid email profile',
      state, nonce, code_challenge: codeChallenge, code_challenge_method: 'S256',
    })
    return Response.redirect(url.href, 302)
  })

  app.get('/interaction/google/callback', async ({ query, request }: any) => {
    const state = String((query as any).state ?? '')
    const code = String((query as any).code ?? '')
    if (!state || !code) return html(errorPage('Google sign-in failed', 'Missing Google response. Start again from your app.', defaultView), 400)
    const [pending] = await db<{ interaction_uid: string; verifier: string; nonce: string }[]>`
      DELETE FROM issuer.google_pending WHERE state = ${state} AND expires_at > now()
      RETURNING interaction_uid, verifier, nonce`
    if (!pending) return html(errorPage('Google sign-in failed', 'Sign-in attempt expired. Start again from your app.', defaultView), 400)

    let claims: any
    try {
      const client = await googleClient(config)
      const currentUrl = new URL(request.url)
      const issuerUrl = new URL(config.issuer)
      currentUrl.protocol = issuerUrl.protocol
      currentUrl.host = issuerUrl.host
      const tokens = await authorizationCodeGrant(client, currentUrl, {
        pkceCodeVerifier: pending.verifier, expectedState: state, expectedNonce: pending.nonce,
        idTokenExpected: true,
      }, { redirect_uri: config.googleRedirectUri })
      claims = tokens.claims() as any
    } catch (error) {
      console.error('Google callback verification failed', error)
      return html(errorPage('Google sign-in failed', 'Google response could not be verified.', defaultView), 400)
    }
    if (claims.email_verified !== true || typeof claims.email !== 'string' || typeof claims.sub !== 'string') {
      return html(errorPage('Google sign-in failed', 'Google account email must be verified.', defaultView), 400)
    }
    const email = claims.email.toLowerCase()
    const byGoogle = await store.findGoogleLink(claims.sub)
    let user
    if (byGoogle) user = await store.findUserById(byGoogle.userId)
    if (!user) {
      user = await store.ensureVerified(email)
      await store.linkGoogle(user.id, claims.sub, email)
    }

    const req = await toNodeRequest(request)
    const { res, done } = createNodeResponse()
    try {
      await provider.interactionFinished(req, res, { login: { accountId: user!.id } }, { mergeWithLastSubmission: false })
      return done
    } catch (err) {
      console.error('google interactionFinished failed', err)
      return html(errorPage('Sign-in could not be completed', 'Open sign-in in the same browser where you started, then try again.', defaultView), 400)
    }
  })
}
