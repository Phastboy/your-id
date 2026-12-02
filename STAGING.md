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
6. **Clients**: set `OIDC_CLIENTS_JSON` with exact Haven/Politane staging redirect URIs and strong per-client secrets.

## Example OIDC clients

```json
[
  {
    "client_id": "haven-staging",
    "client_secret": "REPLACE_HAVEN_SECRET",
    "redirect_uris": ["https://haven-staging.example.com/auth/oidc/callback"],
    "post_logout_redirect_uris": ["https://haven-staging.example.com/"],
    "grant_types": ["authorization_code"],
    "response_types": ["code"],
    "token_endpoint_auth_method": "client_secret_basic"
  },
  {
    "client_id": "politane-staging",
    "client_secret": "REPLACE_POLITANE_SECRET",
    "redirect_uris": ["https://politane-staging.example.com/auth/oidc/callback"],
    "post_logout_redirect_uris": ["https://politane-staging.example.com/"],
    "grant_types": ["authorization_code"],
    "response_types": ["code"],
    "token_endpoint_auth_method": "client_secret_basic"
  }
]
```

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