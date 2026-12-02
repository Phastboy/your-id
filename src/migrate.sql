CREATE SCHEMA IF NOT EXISTS issuer;

CREATE TABLE IF NOT EXISTS issuer.users (
  id uuid PRIMARY KEY,
  email text NOT NULL UNIQUE,
  email_verified_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS issuer.google_links (
  id uuid PRIMARY KEY,
  user_id uuid NOT NULL REFERENCES issuer.users(id) ON DELETE CASCADE,
  google_sub text NOT NULL UNIQUE,
  email text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (user_id)
);

CREATE TABLE IF NOT EXISTS issuer.magic_links (
  id uuid PRIMARY KEY,
  email text NOT NULL,
  token_hash text NOT NULL UNIQUE,
  interaction_uid text NOT NULL,
  expires_at timestamptz NOT NULL,
  used_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS magic_links_email_idx ON issuer.magic_links (email);

CREATE TABLE IF NOT EXISTS issuer.oidc_adapter (
  model text NOT NULL,
  id text NOT NULL,
  payload jsonb NOT NULL,
  grant_id text,
  user_code text,
  uid text,
  expires_at timestamptz,
  consumed_at timestamptz,
  PRIMARY KEY (model, id)
);
CREATE INDEX IF NOT EXISTS oidc_adapter_grant_idx ON issuer.oidc_adapter (grant_id);
CREATE INDEX IF NOT EXISTS oidc_adapter_expires_idx ON issuer.oidc_adapter (expires_at);
CREATE INDEX IF NOT EXISTS oidc_adapter_user_code_idx ON issuer.oidc_adapter (model, user_code);
CREATE INDEX IF NOT EXISTS oidc_adapter_uid_idx ON issuer.oidc_adapter (model, uid);

CREATE TABLE IF NOT EXISTS issuer.google_pending (
  state text PRIMARY KEY,
  interaction_uid text NOT NULL,
  verifier text NOT NULL,
  nonce text NOT NULL,
  expires_at timestamptz NOT NULL
);
