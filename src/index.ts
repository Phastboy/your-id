import { loadConfig } from './config'
import { startIssuer } from './server'

const config = loadConfig()
await startIssuer(config)
