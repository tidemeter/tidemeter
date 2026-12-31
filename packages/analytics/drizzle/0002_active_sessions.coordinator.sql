-- Short-lived state on the application Postgres database, shared by every
-- collector regardless of where the analytics events are ultimately stored.
CREATE TABLE analytics.active_sessions (
  website_id VARCHAR(64) NOT NULL,
  visitor_id VARCHAR(64) NOT NULL,
  session_id VARCHAR(64) NOT NULL,
  started_at TIMESTAMPTZ NOT NULL,
  last_seen_at TIMESTAMPTZ NOT NULL,
  PRIMARY KEY (website_id, visitor_id, session_id)
);

CREATE INDEX idx_active_sessions_last_seen ON analytics.active_sessions (last_seen_at);

-- Serialize even the first two hits from separate replicas. A late flush can
-- extend either end of a recent visit without moving its last activity back.
CREATE FUNCTION analytics.record_activity(
  site varchar, visitor varchar, activity_at timestamptz, new_session varchar
) RETURNS varchar LANGUAGE plpgsql AS $$
DECLARE
  visit varchar;
BEGIN
  PERFORM pg_advisory_xact_lock(hashtextextended(site || ':' || visitor, 0));
  SELECT session_id INTO visit FROM analytics.active_sessions
  WHERE website_id = site AND visitor_id = visitor
    AND last_seen_at > activity_at - interval '30 minutes'
    AND started_at < activity_at + interval '30 minutes'
  -- If a late event bridges two visits already written by separate replicas,
  -- keep subsequent activity on the most recent visit that has begun.
  ORDER BY (started_at <= activity_at) DESC, started_at DESC LIMIT 1 FOR UPDATE;

  IF NOT FOUND THEN
    INSERT INTO analytics.active_sessions
      (website_id, visitor_id, session_id, started_at, last_seen_at)
    VALUES (site, visitor, new_session, activity_at, activity_at);
    RETURN new_session;
  END IF;

  UPDATE analytics.active_sessions
  SET started_at = least(started_at, activity_at),
      last_seen_at = greatest(last_seen_at, activity_at)
  WHERE website_id = site AND visitor_id = visitor AND session_id = visit;
  RETURN visit;
END;
$$;
