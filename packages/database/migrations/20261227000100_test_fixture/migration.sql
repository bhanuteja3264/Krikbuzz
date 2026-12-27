CREATE TABLE fixture_clocks (
  match_id text PRIMARY KEY,
  started_at timestamptz NOT NULL DEFAULT now()
);
