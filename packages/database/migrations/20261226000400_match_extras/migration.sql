CREATE TABLE innings_recaps (
  seq integer PRIMARY KEY,
  recap jsonb NOT NULL
);
CREATE TABLE wicket_subscriptions (
  endpoint text PRIMARY KEY,
  user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  subscription jsonb NOT NULL
);
CREATE INDEX wicket_subscriptions_user ON wicket_subscriptions(user_id);
