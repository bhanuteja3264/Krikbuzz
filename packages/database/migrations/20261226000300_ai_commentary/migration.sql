BEGIN;

CREATE TABLE ball_commentary (
  match_id text NOT NULL,
  seq integer NOT NULL,
  cycle integer NOT NULL CHECK (cycle > 0),
  text text NOT NULL CHECK (length(trim(text)) BETWEEN 1 AND 180),
  source text NOT NULL CHECK (source IN ('ai', 'fallback')),
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (match_id, seq),
  FOREIGN KEY (match_id, seq) REFERENCES match_balls(match_id, seq) ON DELETE CASCADE
);

CREATE INDEX commentary_cycle_seq ON ball_commentary(match_id, cycle, seq);

COMMIT;
