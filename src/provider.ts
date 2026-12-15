import Provider, { type Configuration } from 'oidc-provider'
import type { Sql } from 'postgres'
import { PgAdapter } from './adapter'
import type { IssuerConfig } from './config'
import type { IssuerStore } from './store'
import type { AppRegistry } from './app-metadata'

export function createProvider(db: Sql, store: IssuerStore, config: IssuerConfig, jwks: { keys: any[] }, registry: AppRegistry) {
  const configuration: Configuration = {
    clients: [],
    adapter: PgAdapter(db, (clientId) => registry.get(clientId)),
    jwks,
    conformIdTokenClaims: false,
    cookies: {
      keys: config.cookieKeys,
      names: { interaction: 'yourid_interaction', resume: 'yourid_resume', session: 'yourid_session' },
      short: { path: '/interaction/' },
      long: { path: '/' },
    },
    claims: {
      openid: ['sub'],
      email: ['email', 'email_verified'],
    },
    features: {
      devInteractions: { enabled: false },
      resourceIndicators: { enabled: false },
      rpInitiatedLogout: { enabled: false },
    },
    pkce: { required: () => true, methods: ['S256'] },
    ttl: {
      AccessToken: 300,
      AuthorizationCode: 300,
      IdToken: 300,
      Interaction: 900,
      Session: 24 * 60 * 60,
      Grant: 24 * 60 * 60,
    },
    async findAccount(_ctx: any, id: string) {
      const user = await store.findUserById(id)
      if (!user) return undefined
      return {
        accountId: id,
        async claims() {
          return { sub: id, email: user.email, email_verified: Boolean(user.emailVerifiedAt) }
        },
      }
    },
    async extraTokenClaims(_ctx: any, token: any) {
      if (token.kind !== 'IdToken' && token.kind !== 'AccessToken') return {}
      const user = await store.findUserById(token.accountId)
      if (!user) return {}
      return { email: user.email, email_verified: Boolean(user.emailVerifiedAt) }
    },
    interactions: {
      url(_ctx: any, interaction: any) {
        return `/interaction/${interaction.uid}`
      },
    },
  }

  const provider = new Provider(config.issuer, configuration)
  provider.proxy = config.trustProxy
  return provider
}
