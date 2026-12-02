import express from 'express'
import { generateKeyPair, exportJWK } from 'jose'
import { createDb } from './db'
import { migrate } from './migrations'
import { createStore } from './store'
import { createMailer } from './email'
import { createProvider } from './provider'
import { registerInteractions } from './interactions'
import type { IssuerConfig } from './config'

async function loadJwks(config: IssuerConfig) {
  if (config.jwksJson) {
    const parsed = JSON.parse(config.jwksJson)
    if (!parsed?.keys?.length) throw new Error('ISSUER_JWKS_JSON must contain a keys array')
    return parsed
  }
  if (config.isProduction) throw new Error('ISSUER_JWKS_JSON is required in production')
  console.warn('WARNING: generating ephemeral development JWKS; set ISSUER_JWKS_JSON for persistent keys')
  const { privateKey } = await generateKeyPair('RS256', { extractable: true })
  const jwk = await exportJWK(privateKey)
  jwk.kid = 'dev-issuer-key-1'
  jwk.alg = 'RS256'
  jwk.use = 'sig'
  return { keys: [jwk] }
}

export async function createIssuerApp(config: IssuerConfig) {
  const db = createDb(config.databaseUrl)
  await migrate(db)
  const store = createStore(db)
  const sendMail = createMailer(config)
  const jwks = await loadJwks(config)
  const provider = createProvider(db, store, config, jwks)

  const app = express()
  app.set('trust proxy', config.trustProxy)
  app.use(express.urlencoded({ extended: false }))
  app.use(express.json())
  app.get('/health', (_req, res) => res.json({ ok: true, issuer: config.issuer }))
  registerInteractions(app, provider, db, store, sendMail, config)
  app.use(provider.callback())
  return { app, db, provider }
}

export async function startIssuer(config: IssuerConfig) {
  const { app } = await createIssuerApp(config)
  const host = process.env.HOST ?? '0.0.0.0'
  return new Promise<ReturnType<typeof app.listen>>((resolve) => {
    const server = app.listen(config.port, host, () => {
      console.log(`your-id listening on ${host}:${config.port} (${config.issuer})`)
      resolve(server)
    })
  })
}
