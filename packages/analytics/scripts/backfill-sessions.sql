-- Run against the analytics database after upgrading all writers.
-- Leave the current 30-minute block to live ingestion.
WITH first_events AS (
  SELECT DISTINCT ON (website_id, session_id, visitor_id)
    website_id, session_id, visitor_id, "timestamp" AS started_at,
    last_value("timestamp") OVER visit AS ended_at,
    url_path AS entry_page, last_value(url_path) OVER visit AS exit_page,
    count(*) FILTER (WHERE event_name = 'pageview') OVER visit AS pageviews,
    count(*) FILTER (WHERE event_name <> 'pageview') OVER visit AS events,
    referrer_domain, referrer_path, utm_source, utm_medium, utm_campaign,
    country, region, city, browser, os, device_type, screen_size
  FROM analytics.page_events
  WHERE "timestamp" < date_bin('30 minutes', now(), TIMESTAMPTZ '2000-01-01 00:00:00+00')
  WINDOW visit AS (
    PARTITION BY website_id, session_id, visitor_id
    ORDER BY "timestamp", id
    ROWS BETWEEN UNBOUNDED PRECEDING AND UNBOUNDED FOLLOWING
  )
  ORDER BY website_id, session_id, visitor_id, "timestamp", id
)
INSERT INTO analytics.sessions AS s (
  id, website_id, visitor_id, started_at, ended_at, duration, entry_page, exit_page,
  pageviews, events, is_bounce, referrer_domain, referrer_path,
  utm_source, utm_medium, utm_campaign, country, region, city, browser, os, device_type, screen_size
)
SELECT
  session_id, website_id, visitor_id, started_at, ended_at,
  floor(extract(epoch FROM ended_at - started_at)), entry_page, exit_page,
  pageviews, events, pageviews + events = 1, referrer_domain, referrer_path,
  utm_source, utm_medium, utm_campaign, country, region, city, browser, os, device_type, screen_size
FROM first_events
-- A session that straddled the upgrade may already have a partial row.
ON CONFLICT (id) DO UPDATE SET
  started_at = excluded.started_at, ended_at = excluded.ended_at, duration = excluded.duration,
  entry_page = excluded.entry_page, exit_page = excluded.exit_page,
  pageviews = excluded.pageviews, events = excluded.events, is_bounce = excluded.is_bounce,
  referrer_domain = excluded.referrer_domain, referrer_path = excluded.referrer_path,
  utm_source = excluded.utm_source, utm_medium = excluded.utm_medium, utm_campaign = excluded.utm_campaign,
  country = excluded.country, region = excluded.region, city = excluded.city,
  browser = excluded.browser, os = excluded.os, device_type = excluded.device_type, screen_size = excluded.screen_size
WHERE s.website_id = excluded.website_id AND s.visitor_id = excluded.visitor_id
  AND s.pageviews + s.events < excluded.pageviews + excluded.events;
