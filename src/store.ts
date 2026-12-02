import type { Sql } from 'postgres'

export type IssuerUser = { id: string; email: string; emailVerifiedAt: Date | null }

export function createStore(db: Sql) {
  return {
    async findUserById(id: string): Promise<IssuerUser | null> {
      const [row] = await db<IssuerUser[]>`SELECT id, email, email_verified_at as "emailVerifiedAt" FROM issuer.users WHERE id = ${id}`
      return row ?? null
    },
    async findUserByEmail(email: string): Promise<IssuerUser | null> {
      const [row] = await db<IssuerUser[]>`SELECT id, email, email_verified_at as "emailVerifiedAt" FROM issuer.users WHERE lower(email) = lower(${email})`
      return row ?? null
    },
    async createUser(email: string, verified = false): Promise<IssuerUser> {
      const id = crypto.randomUUID()
      const [row] = await db<IssuerUser[]>`
        INSERT INTO issuer.users (id, email, email_verified_at)
        VALUES (${id}, ${email.toLowerCase()}, ${verified ? new Date() : null})
        RETURNING id, email, email_verified_at as "emailVerifiedAt"`
      return row!
    },
    async ensureVerified(email: string): Promise<IssuerUser> {
      const existing = await this.findUserByEmail(email)
      if (existing) {
        if (!existing.emailVerifiedAt) {
          const [row] = await db<IssuerUser[]>`UPDATE issuer.users SET email_verified_at = now(), updated_at = now() WHERE id = ${existing.id} RETURNING id, email, email_verified_at as "emailVerifiedAt"`
          return row!
        }
        return existing
      }
      return this.createUser(email, true)
    },
    async findGoogleLink(googleSub: string) {
      const [row] = await db<{ userId: string }[]>`SELECT user_id as "userId" FROM issuer.google_links WHERE google_sub = ${googleSub}`
      return row ?? null
    },
    async linkGoogle(userId: string, googleSub: string, email: string) {
      await db`INSERT INTO issuer.google_links (id, user_id, google_sub, email)
        VALUES (${crypto.randomUUID()}, ${userId}, ${googleSub}, ${email.toLowerCase()})
        ON CONFLICT (google_sub) DO UPDATE SET user_id = EXCLUDED.user_id, email = EXCLUDED.email, updated_at = now()`
    },
    async createMagicLink(email: string, tokenHash: string, interactionUid: string, expiresAt: Date) {
      await db`UPDATE issuer.magic_links SET used_at = now() WHERE lower(email) = lower(${email}) AND used_at IS NULL`
      const id = crypto.randomUUID()
      await db`INSERT INTO issuer.magic_links (id, email, token_hash, interaction_uid, expires_at)
        VALUES (${id}, ${email.toLowerCase()}, ${tokenHash}, ${interactionUid}, ${expiresAt})`
      return id
    },
    async consumeMagicLink(tokenHash: string) {
      const [row] = await db<{ email: string; interactionUid: string }[]>`
        UPDATE issuer.magic_links SET used_at = now()
        WHERE token_hash = ${tokenHash} AND used_at IS NULL AND expires_at > now()
        RETURNING email, interaction_uid as "interactionUid"`
      return row ?? null
    },
    async peekMagicLink(tokenHash: string) {
      const [row] = await db<{ email: string; interactionUid: string }[]>`
        SELECT email, interaction_uid as "interactionUid" FROM issuer.magic_links
        WHERE token_hash = ${tokenHash} AND used_at IS NULL AND expires_at > now()`
      return row ?? null
    },
  }
}

export type IssuerStore = ReturnType<typeof createStore>
