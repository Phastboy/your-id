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

3. Configure at least one OIDC client in `OIDC_CLIENTS_JSON`.
   Set the optional `client_name` to show a custom app name on the sign-in handoff.
   Haven, Politane, and Pomoe use their known names by default. Recovery links
   use the origin of the registered callback. They restart sign-in for Haven
   and Politane, open the account page for Pomoe, and open the home page for
   other named clients.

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
- Register exact redirect URIs per client; use PKCE S256.

## Database

Migrations live in `src/migrate.sql` and are applied by `bun run migrate` or automatically on startup.

## Development notes

- `dev/fake-google.ts` can be used as a local Google-like OIDC test double. It is not a real Google integration.
- Do not use dev keys, default cookie keys, or file mail in production.

## License

TBD.