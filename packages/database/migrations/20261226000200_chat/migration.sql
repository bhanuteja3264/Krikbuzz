BEGIN;

CREATE TABLE chat_messages (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  match_id text NOT NULL,
  cycle integer NOT NULL CHECK (cycle > 0),
  user_id uuid NOT NULL REFERENCES users(id),
  public_name text NOT NULL CHECK (length(trim(public_name)) BETWEEN 1 AND 60),
  body text NOT NULL CHECK (length(trim(body)) BETWEEN 1 AND 500),
  moderation_status text NOT NULL CHECK (moderation_status IN ('approved', 'blocked', 'removed')),
  created_at timestamptz NOT NULL DEFAULT now(),
  removed_at timestamptz,
  CHECK ((moderation_status = 'removed') = (removed_at IS NOT NULL))
);

CREATE INDEX chat_cycle_time ON chat_messages(match_id, cycle, created_at DESC);
CREATE INDEX chat_user_time ON chat_messages(user_id, created_at DESC);

CREATE TABLE chat_post_limits (
  id bigserial PRIMARY KEY,
  user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX chat_post_limits_user_time ON chat_post_limits(user_id, created_at);

COMMIT;
