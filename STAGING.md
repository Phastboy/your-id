# your-id staging readiness

Local-prepared artifacts only. No deployment performed.

## What to deploy

- Repo: `phastboy/your-id`
- Runtime: Node 22 + Elysia (`@elysiajs/node`), `oidc-provider`
- Start: `node --import tsx src/index.ts`
- Health: `GET /health`
- Discovery: `GET /.well-known/openid-configuration`

## Preflight

1. **Postgres**: create staging DB/user; set `DATABASE_URL`.
2. **Secrets**: generate strong `ISSUER_COOKIE_KEYS` and persistent `ISSUER_JWKS_JSON` (store in secret manager). Do not use dev ephemeral keys.
3. **Issuer URL**: set `ISSUER_URL` to public HTTPS staging origin; set `TRUST_PROXY=true` behind trusted proxy/LB.
4. **Email**: configure `SMTP_URL` and `SMTP_FROM` for real email sign-in. `MAIL_FILE` is dev-only and blocked in production mode.
5. **Google (optional)**: configure Google OAuth client with redirect `https://<auth-staging>/interaction/google/callback`, then set `GOOGLE_CLIENT_ID/SECRET/ISSUER/REDIRECT_URI`.
6. **Client enrollments**: set `OIDC_CLIENT_ENROLLMENTS_JSON` with trusted app metadata URLs and strong per-client secrets. Each app must publish its own metadata record (name, origin, redirect/restart/post-logout URLs, grant/response types, token auth method) at the configured `metadata_url`.

## Example OIDC client enrollments

```json
[
  {
    "client_id": "haven-staging",
    "metadata_url": "https://haven-staging.example.com/.well-known/your-id-client",
    "client_secret": "REPLACE_HAVEN_SECRET"
  },
  {
    "client_id": "politane-staging",
    "metadata_url": "https://politane-staging.example.com/.well-known/your-id-client",
    "client_secret": "REPLACE_POLITANE_SECRET"
  }
]
```

The app-side metadata record is the source of truth for display name, restart URL, callback URLs, post-logout URLs, and grant/response declarations. Your ID refreshes metadata within the configured window (`OIDC_METADATA_REFRESH_MS`, default 60s) and fails explicitly after `OIDC_METADATA_MAX_STALE_MS` (default 5m) if refresh cannot recover.

## Deploy steps (operator)

1. Build image: `docker build -t your-id:staging .`
2. Provide env vars from `.env.staging.example` via secret manager/platform config.
3. Run migrations before/with startup: `node --import tsx src/migrate.ts` (startup also runs migrations, but explicit migrate step is clearer).
4. Start service: `node --import tsx src/index.ts`.
5. Verify:
   - `GET /health` returns `{ ok: true, ... }`
   - `GET /.well-known/openid-configuration` returns issuer metadata with staging issuer
   - No `WARNING: generating ephemeral development JWKS` in logs

## Staging smoke checks (after Haven/Politane configured)

- Haven sign-in redirects to your-id shared sign-in page.
- Politane sign-in redirects to same your-id page.
- Email sign-in sends real mail; link single-use/15m/resend invalidates old; explicit confirm.
- First-time verified identity creates fresh local profile in app.
- Existing account without link returns linking-required flow; email match alone does not auto-link.
- Safe return_to preserved; invalid return_to rejected.
- Google sign-in works only if configured with real staging Google client.

## Not ready for production

- No rate limiting / abuse controls beyond basics.
- No admin UI for client registration (env JSON only).
- No key rotation workflow.
- No audit/event export.
- No full automated test suite/CI in this scaffold.
- Security review required before production.