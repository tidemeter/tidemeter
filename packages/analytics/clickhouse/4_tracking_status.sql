-- Historical events cannot establish whether the tracker sent them.
ALTER TABLE page_events
  ADD COLUMN IF NOT EXISTS tracker UInt8 DEFAULT 0,
  ADD COLUMN IF NOT EXISTS excluded_properties UInt8 DEFAULT 0;
