import { readFile } from 'node:fs/promises'
import { join } from 'node:path'
import type { SQL } from 'bun'

export async function migrate(db: SQL) {
  const sql = await readFile(join(import.meta.dir, 'migrate.sql'), 'utf8')
  await db.unsafe(sql)
}
