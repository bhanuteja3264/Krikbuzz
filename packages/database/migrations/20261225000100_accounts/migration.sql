BEGIN;
CREATE TABLE users (
  id uuid PRIMARY KEY,
  cognito_subject text NOT NULL UNIQUE,
  email text NOT NULL,
  email_verified boolean NOT NULL DEFAULT false,
  display_name text NOT NULL CHECK (length(trim(display_name)) BETWEEN 1 AND 60),
  anonymous_alias text NOT NULL UNIQUE,
  identity_preference text NOT NULL DEFAULT 'name' CHECK (identity_preference IN ('name', 'alias')),
  role text NOT NULL DEFAULT 'fan' CHECK (role IN ('fan', 'admin')),
  can_moderate_chat boolean NOT NULL DEFAULT false,
  chat_muted_until timestamptz,
  status text NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'banned')),
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE admin_audit (
  id uuid PRIMARY KEY,
  actor_id uuid NOT NULL REFERENCES users(id),
  action text NOT NULL,
  target_type text NOT NULL,
  target_id text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX audit_actor_time ON admin_audit(actor_id, created_at DESC);
COMMIT;
