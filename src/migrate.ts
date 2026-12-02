import { loadConfig } from './config'
import { createDb } from './db'
import { migrate } from './migrations'

const config = loadConfig()
const db = createDb(config.databaseUrl)
await migrate(db)
console.log('migrations applied')
await db.close?.()
