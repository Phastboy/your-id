import { readFile } from 'node:fs/promises'
import { Elysia } from 'elysia'
import { node } from '@elysiajs/node'
import { generateKeyPair, exportJWK } from 'jose'
import { createDb } from './db'
import { migrate } from './migrations'
import { createStore } from './store'
import { createMailer } from './email'
import { createProvider } from './provider'
import { registerInteractions } from './interactions'
import { toNodeRequest, createNodeResponse } from './node-http-bridge'
import { createAppRegistry } from './app-metadata'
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
  const registry = createAppRegistry(config)
  await Promise.all(config.enrollments.filter(e => !e.disabled).map(async (e) => {
    try { await registry.getRequired(e.client_id) }
    catch (err) { console.warn(`[your-id] app metadata not ready for ${e.client_id}:`, err instanceof Error ? err.message : err) }
  }))
  const provider = createProvider(db, store, config, jwks, registry)
  const callback = provider.callback()

  const app = new Elysia({ adapter: node() })
    .get('/health', () => ({ ok: true, issuer: config.issuer }))
    .get('/assets/:file', async ({ params }) => {
      const { file } = params
      if (file !== 'auth.css' && file !== 'dm-sans-latin.woff2' && file !== 'dm-sans-latin-ext.woff2')
        return new Response(null, { status: 404 })
      const bytes = await readFile(new URL('./assets/' + file, import.meta.url))
      return new Response(bytes, { headers: {
        'content-type': file === 'auth.css' ? 'text/css; charset=utf-8' : 'font/woff2',
        'cache-control': 'public, max-age=300',
        'x-content-type-options': 'nosniff',
      } })
    })

  registerInteractions(app, provider, db, store, sendMail, config, registry)

  app.all('*', async ({ request }) => {
    const req = await toNodeRequest(request)
    const { res, done } = createNodeResponse()
    callback(req, res, (err?: any) => {
      if (err) {
        console.error(err)
        if (!res.headersSent) res.writeHead(500, { 'content-type': 'text/plain' })
        res.end('Internal Server Error')
      } else if (!res.headersSent) {
        res.writeHead(404, { 'content-type': 'text/plain' })
        res.end('Not Found')
      }
    })
    return done
  })

  return { app, db, provider }
}

export async function startIssuer(config: IssuerConfig) {
  const { app } = await createIssuerApp(config)
  const host = process.env.HOST ?? '0.0.0.0'
  app.listen({ port: config.port, hostname: host }, () => {
    console.log(`your-id listening on ${host}:${config.port} (${config.issuer})`)
  })
  return app
}
