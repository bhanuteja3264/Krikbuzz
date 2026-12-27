ALTER TABLE over_predictions DROP CONSTRAINT over_predictions_innings_check,
  ADD CONSTRAINT over_predictions_innings_check CHECK (
    innings BETWEEN 1 AND CASE WHEN match_id='ind-nz-test' THEN 4 ELSE 2 END
  );
ALTER TABLE innings_recaps ADD COLUMN match_id text NOT NULL DEFAULT 'demo',
  DROP CONSTRAINT innings_recaps_pkey, ADD PRIMARY KEY (match_id,seq);
ALTER TABLE wicket_subscriptions ADD COLUMN match_id text NOT NULL DEFAULT 'demo',
  DROP CONSTRAINT wicket_subscriptions_pkey, ADD PRIMARY KEY (match_id,endpoint);
