import { createHmac, timingSafeEqual } from 'node:crypto'
import type { IssuerConfig } from './config'
import type { SignInView } from './views'

type InteractionClient = { clientId: string; redirectUri: string }
const appNames = new Map([['haven', 'Haven'], ['politane', 'Politane'], ['pomoe', 'Pomoe']])
const recoveryLifetimeMs = 24 * 60 * 60 * 1000

export function clientForInteraction(config: IssuerConfig, params?: Record<string, unknown>): InteractionClient | undefined {
  const client = config.clients.find(item => item.client_id === params?.client_id)
  const redirectUri = params?.redirect_uri
  if (client && typeof redirectUri === 'string' && client.redirect_uris.includes(redirectUri))
    return { clientId: client.client_id, redirectUri }
}

export function signInView(config: IssuerConfig, client?: InteractionClient): SignInView {
  const view = { brandName: config.brandName }
  if (!client) return view
  const registered = config.clients.find(item => item.client_id === client.clientId && item.redirect_uris.includes(client.redirectUri))
  if (!registered) return view
  const app = client.clientId.replace(/-(?:staging|sandbox|dev|production)$/, '')
  const appName = registered.client_name ?? appNames.get(app)
  if (!appName) return view
  const callback = new URL(client.redirectUri)
  if (!(callback.protocol === 'https:' || callback.protocol === 'http:' && ['localhost', '127.0.0.1', '[::1]'].includes(callback.hostname)))
    return { ...view, appName }
  const path = callback.pathname === '/auth/oidc/callback' && ['haven', 'politane'].includes(app)
    ? '/auth/oidc/start' : app === 'pomoe' ? '/account' : '/'
  return { ...view, appName, restartUrl: new URL(path, callback.origin).href }
}

function signature(key: string, payload: string) {
  return createHmac('sha256', key).update('your-id:interaction-recovery:v1:' + payload).digest()
}

export function createRecoveryContext(config: IssuerConfig, uid: string, client: InteractionClient | undefined) {
  if (!client) return undefined
  const payload = Buffer.from(JSON.stringify([uid, client.clientId, client.redirectUri, Date.now() + recoveryLifetimeMs])).toString('base64url')
  return payload + '.' + signature(config.cookieKeys[0]!, payload).toString('base64url')
}

export function readRecoveryContext(config: IssuerConfig, uid: string, context: string): InteractionClient | undefined {
  if (!/^[\w-]{1,3000}\.[\w-]{43}$/.test(context)) return undefined
  const [payload, signed] = context.split('.') as [string, string]
  const digest = Buffer.from(signed, 'base64url')
  if (digest.length !== 32 || !config.cookieKeys.some(key => timingSafeEqual(digest, signature(key, payload)))) return undefined
  try {
    const [signedUid, clientId, redirectUri, expiry] = JSON.parse(Buffer.from(payload, 'base64url').toString('utf8'))
    if (signedUid === uid && Number.isSafeInteger(expiry) && expiry > Date.now())
      return clientForInteraction(config, { client_id: clientId, redirect_uri: redirectUri })
  } catch {
    return undefined
  }
}
