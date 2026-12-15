import { createHmac, timingSafeEqual } from 'node:crypto'
import type { IssuerConfig, OidcClientConfig } from './config'
import type { SignInView } from './views'
import type { AppRegistry } from './app-metadata'

export type InteractionClient = { clientId: string; redirectUri: string }
const recoveryLifetimeMs = 24 * 60 * 60 * 1000

export function signInView(config: Pick<IssuerConfig, 'brandName'>, client?: OidcClientConfig): SignInView {
  if (!client) return { brandName: config.brandName }
  return { brandName: config.brandName, appName: client.client_name, restartUrl: client.restart_url }
}

function signature(key: string, payload: string) {
  return createHmac('sha256', key).update('your-id:interaction-recovery:v1:' + payload).digest()
}

export function createRecoveryContext(config: Pick<IssuerConfig, 'cookieKeys'>, uid: string, client: InteractionClient | undefined) {
  if (!client) return undefined
  const payload = Buffer.from(JSON.stringify([uid, client.clientId, client.redirectUri, Date.now() + recoveryLifetimeMs])).toString('base64url')
  return payload + '.' + signature(config.cookieKeys[0]!, payload).toString('base64url')
}

export async function readRecoveryContext(
  config: Pick<IssuerConfig, 'cookieKeys'>,
  registry: AppRegistry,
  uid: string,
  context: string,
): Promise<OidcClientConfig | undefined> {
  if (!/^[\w-]{1,3000}\.[\w-]{43}$/.test(context)) return undefined
  const [payload, signed] = context.split('.') as [string, string]
  const digest = Buffer.from(signed, 'base64url')
  if (digest.length !== 32 || !config.cookieKeys.some(key => timingSafeEqual(digest, signature(key, payload)))) return undefined
  try {
    const [signedUid, clientId, redirectUri, expiry] = JSON.parse(Buffer.from(payload, 'base64url').toString('utf8'))
    if (signedUid !== uid || !Number.isSafeInteger(expiry) || expiry <= Date.now()) return undefined
    return await registry.resolveInteractionClientIfEnrolled(clientId, redirectUri)
  } catch {
    return undefined
  }
}
