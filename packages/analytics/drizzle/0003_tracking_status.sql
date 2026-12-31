-- Historical events cannot establish whether the tracker sent them.
ALTER TABLE analytics.page_events
  ADD COLUMN IF NOT EXISTS tracker BOOLEAN NOT NULL DEFAULT FALSE,
  ADD COLUMN IF NOT EXISTS excluded_properties SMALLINT NOT NULL DEFAULT 0;
