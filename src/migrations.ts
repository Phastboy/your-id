import { readFile } from 'node:fs/promises'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import type { Sql } from 'postgres'

export async function migrate(db: Sql) {
  const sql = await readFile(join(dirname(fileURLToPath(import.meta.url)), 'migrate.sql'), 'utf8')
  await db.unsafe(sql)
}
