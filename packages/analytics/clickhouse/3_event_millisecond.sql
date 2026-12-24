-- Keep the existing DateTime sorting key. Older events have second precision.
ALTER TABLE page_events ADD COLUMN IF NOT EXISTS millisecond UInt16 DEFAULT 0;
