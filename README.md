# Your ID

Self-hosted OpenID Connect sign-in service for Haven, Politane, and future products.

It provides one shared sign-in page with passwordless email and optional Google sign-in, while each product keeps its own OIDC client, local app session, and authorization rules.

## Status

This repo is an extracted, production-shaped starting point from the local sandbox prototype. It is **not** production-ready yet. Before any live use, complete security review, key management, deployment hardening, observability, backups, rate limiting, and real provider/email verification.

## What it owns

- Issuer identity and OIDC flows (authorization code + PKCE S256)
- Shared sign-in UI: passwordless email + Continue with Google
- Email magic links: 15-minute expiry, single-use, resend invalidates prior unused links, explicit confirmation
- Google account linking by verified Google `sub` / verified email
- OIDC adapter/session persistence in PostgreSQL

## What apps own

- Product-local user/profile records and permissions
- App session cookies
- Account linking proof-of-control policy (never auto-link by email alone)
- Safe `return_to` handling on app start routes

## Runtime

Runs on **Node.js LTS** with **Elysia + `@elysiajs/node`**. `oidc-provider` is Node-LTS supported; do not run this service on Bun in production.

## Quick start (local dev)

1. Install deps:

```bash
bun install
```

2. Create a PostgreSQL database and set env vars (see `.env.example`).

3. Configure at least one enrolled app in `OIDC_CLIENT_ENROLLMENTS_JSON`.

   Each enrollment is a trusted binding to an app-owned metadata endpoint:

   ```json
   [
     {
       "client_id": "haven-staging",
       "metadata_url": "https://haven.example/.well-known/your-id-client",
       "client_secret": "..."
     }
   ]
   ```

   Your ID fetches metadata only from the configured `metadata_url` (no redirects),
   validates it strictly, and uses it for sign-in and OIDC client configuration.
   Client secrets stay in the secret store; metadata responses must not contain credentials.

4. Run migrations and start:

```bash
bun run migrate
bun run dev
```

The issuer listens on `PORT` (default 3000). Health check: `GET /health`.

## Configuration

See `.env.example` for all variables.

Important production requirements:
- Set strong `ISSUER_COOKIE_KEYS`.
- Provide persistent `ISSUER_JWKS_JSON` (do not rely on ephemeral dev keys).
- Configure SMTP (`SMTP_URL`, `SMTP_FROM`); `MAIL_FILE` is dev-only.
- Configure real Google OAuth credentials if Google sign-in is enabled.
- Run behind TLS; set `TRUST_PROXY=true` only when behind a trusted proxy.
- Enroll each app with an exact `metadata_url`; Your ID never follows metadata redirects.

## App metadata contract

Each enrolled app publishes a JSON document (versioned) at its trusted `metadata_url`.
Required fields:

```json
{
  "version": 1,
  "client_id": "haven-staging",
  "client_name": "Haven",
  "origin": "https://haven.example",
  "redirect_uris": ["https://haven.example/auth/oidc/callback"],
  "post_logout_redirect_uris": [],
  "restart_url": "https://haven.example/auth/oidc/start",
  "grant_types": ["authorization_code"],
  "response_types": ["code"],
  "token_endpoint_auth_method": "client_secret_basic"
}
```

Validation rules:
- schema is strict (unknown/missing/null/blank/malformed/unsupported values fail with an actionable error)
- `client_id` must match the enrolled client id
- `origin` must be a canonical origin; `redirect_uris`, `post_logout_redirect_uris`, and `restart_url` must be exact absolute URLs on that origin
- `redirect_uris` must be non-empty; `post_logout_redirect_uris` may be empty (meaning no issuer logout redirect)
- `grant_types` must include `authorization_code`; `response_types` must include `code`

Refresh/cache behavior:
- metadata is fetched with a bounded timeout (`OIDC_METADATA_TIMEOUT_MS`, default `5000`)
- a valid record is fresh for `OIDC_METADATA_REFRESH_MS` (default `60000`)
- on refresh failure, the last valid record remains usable until `OIDC_METADATA_MAX_STALE_MS` (default `300000`), then requests fail explicitly until refresh succeeds
- valid updates are applied atomically (no partial record updates)
- disabled enrollments (`"disabled": true`) stop working immediately

## Database

Migrations live in `src/migrate.sql` and are applied by `bun run migrate` or automatically on startup.

## Development notes

- `dev/fake-google.ts` can be used as a local Google-like OIDC test double. It is not a real Google integration.
- Do not use dev keys, default cookie keys, or file mail in production.

## License

TBD.