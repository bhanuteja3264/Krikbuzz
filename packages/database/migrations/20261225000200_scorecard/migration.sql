CREATE TABLE match_balls (
  match_id text NOT NULL,
  seq integer NOT NULL CHECK (seq > 0),
  delivery jsonb NOT NULL,
  PRIMARY KEY (match_id, seq)
);
