CREATE TABLE ai_daily_usage (
  day date PRIMARY KEY,
  calls integer NOT NULL CHECK(calls >= 0)
);
