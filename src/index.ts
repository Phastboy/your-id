import { existsSync } from 'node:fs'
import { loadConfig } from './config'
import { startIssuer } from './server'

if (existsSync('.env')) process.loadEnvFile('.env')

const config = loadConfig()
await startIssuer(config)
