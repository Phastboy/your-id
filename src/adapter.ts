import type { Sql } from 'postgres'

export function PgAdapter(db: Sql) {
  return class PostgresAdapter {
    name: string
    constructor(name: string) { this.name = name }

    async upsert(id: string, payload: any, expiresIn: number) {
      const expiresAt = expiresIn ? new Date(Date.now() + expiresIn * 1000) : null
      await db`INSERT INTO issuer.oidc_adapter (model, id, payload, grant_id, user_code, uid, expires_at)
        VALUES (${this.name}, ${id}, ${JSON.stringify(payload)}::jsonb, ${payload.grantId ?? null}, ${payload.userCode ?? null}, ${payload.uid ?? null}, ${expiresAt})
        ON CONFLICT (model, id) DO UPDATE SET
          payload = EXCLUDED.payload,
          grant_id = EXCLUDED.grant_id,
          user_code = EXCLUDED.user_code,
          uid = EXCLUDED.uid,
          expires_at = EXCLUDED.expires_at`
    }

    async find(id: string) {
      const [row] = await db<{ payload: any; consumed_at: Date | null }[]>`
        SELECT payload, consumed_at FROM issuer.oidc_adapter
        WHERE model = ${this.name} AND id = ${id}
          AND (expires_at IS NULL OR expires_at > now())`
      if (!row) return undefined
      const payload = typeof row.payload === 'string' ? JSON.parse(row.payload) : row.payload
      if (row.consumed_at) payload.consumed = true
      return payload
    }

    async findByUserCode(userCode: string) {
      const [row] = await db<{ id: string }[]>`
        SELECT id FROM issuer.oidc_adapter
        WHERE model = ${this.name} AND user_code = ${userCode}
          AND (expires_at IS NULL OR expires_at > now())`
      return row ? this.find(row.id) : undefined
    }

    async findByUid(uid: string) {
      const [row] = await db<{ id: string }[]>`
        SELECT id FROM issuer.oidc_adapter
        WHERE model = ${this.name} AND uid = ${uid}
          AND (expires_at IS NULL OR expires_at > now())`
      return row ? this.find(row.id) : undefined
    }

    async consume(id: string) {
      await db`UPDATE issuer.oidc_adapter SET consumed_at = now() WHERE model = ${this.name} AND id = ${id}`
    }

    async destroy(id: string) {
      await db`DELETE FROM issuer.oidc_adapter WHERE model = ${this.name} AND id = ${id}`
    }

    async revokeByGrantId(grantId: string) {
      await db`DELETE FROM issuer.oidc_adapter WHERE grant_id = ${grantId}`
    }
  }
}
