CREATE TABLE over_predictions (
  match_id text NOT NULL,
  cycle integer NOT NULL,
  innings integer NOT NULL CHECK (innings IN (1,2)),
  over_no integer NOT NULL CHECK (over_no > 0),
  user_id uuid NOT NULL REFERENCES users(id),
  bucket text NOT NULL CHECK (bucket IN ('0-5','6-10','11+')),
  points integer CHECK (points IN (0,3,10)),
  PRIMARY KEY(match_id,cycle,innings,over_no,user_id)
);
CREATE INDEX ball_over_lookup ON match_balls(match_id, ((delivery->>'cycle')::integer), ((delivery->>'innings')::integer), ((delivery->>'over')::integer));
