import { existsSync } from 'node:fs'
import { loadConfig } from './config'
import { createDb } from './db'
import { migrate } from './migrations'

if (existsSync('.env')) process.loadEnvFile('.env')

const config = loadConfig()
const db = createDb(config.databaseUrl)
await migrate(db)
console.log('migrations applied')
await db.end()
