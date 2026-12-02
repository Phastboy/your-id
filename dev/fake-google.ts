/**
 * DEV/TEST ONLY - local fake Google-like OIDC provider.
 * Do not use in production. Real deployments must use Google OAuth credentials.
 */
import Provider from 'oidc-provider'
import { generateKeyPair, exportJWK } from 'jose'
import http from 'node:http'

const port = Number(process.env.FAKE_GOOGLE_PORT ?? 58082)
const issuer = process.env.FAKE_GOOGLE_ISSUER ?? `http://localhost:${port}`
const redirectUri = process.env.FAKE_GOOGLE_REDIRECT_URI ?? 'http://localhost:3000/interaction/google/callback'

const { privateKey } = await generateKeyPair('RS256', { extractable: true })
const jwk = await exportJWK(privateKey)
jwk.kid = 'fake-google-1'; jwk.alg = 'RS256'; jwk.use = 'sig'

const provider = new Provider(issuer, {
  clients: [{
    client_id: process.env.FAKE_GOOGLE_CLIENT_ID ?? 'your-id-dev',
    client_secret: process.env.FAKE_GOOGLE_CLIENT_SECRET ?? 'your-id-dev-secret',
    redirect_uris: [redirectUri],
    grant_types: ['authorization_code'],
    response_types: ['code'],
    token_endpoint_auth_method: 'client_secret_basic',
  }],
  jwks: { keys: [jwk] },
  conformIdTokenClaims: false,
  claims: { openid: ['sub'], email: ['email', 'email_verified'], profile: ['name'] },
  features: { devInteractions: { enabled: true }, rpInitiatedLogout: { enabled: false } },
  interactions: { url(_ctx: any, interaction: any) { return `/interaction/${interaction.uid}` } },
  ttl: { AccessToken: 300, AuthorizationCode: 300, IdToken: 300, Interaction: 900, Session: 86400 },
  async findAccount(_ctx: any, id: string) {
    const accounts: Record<string, any> = {
      'google-ada': { sub: 'google-ada', email: 'googleada@example.test', email_verified: true, name: 'Google Ada' },
      'google-grace': { sub: 'google-grace', email: 'googlegrace@example.test', email_verified: true, name: 'Google Grace' },
    }
    const account = accounts[id]
    if (!account) return undefined
    return { accountId: id, async claims() { return account } }
  },
}) as any
provider.proxy = false

const callback = provider.callback()
const server = http.createServer((req, res) => {
  if (req.url === '/health') {
    res.writeHead(200, { 'content-type': 'application/json' })
    res.end(JSON.stringify({ ok: true, issuer }))
    return
  }
  callback(req, res)
})

server.listen(port, '127.0.0.1', () => console.log(`fake google listening on ${issuer}`))
