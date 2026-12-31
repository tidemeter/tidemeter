-- TideMeter ClickHouse initialization
CREATE DATABASE IF NOT EXISTS tidemeter_analytics;

CREATE TABLE IF NOT EXISTS tidemeter_analytics.page_events (
    id UUID DEFAULT generateUUIDv4(),
    website_id UUID,
    session_id String,
    visitor_id String,
    timestamp DateTime('UTC'),
    millisecond UInt16 DEFAULT 0,
    event_name LowCardinality(String) DEFAULT 'pageview',
    url_path String DEFAULT '/',
    url_query String DEFAULT '',
    referrer_path String DEFAULT '',
    referrer_domain LowCardinality(String) DEFAULT '',
    utm_source LowCardinality(String) DEFAULT '',
    utm_medium LowCardinality(String) DEFAULT '',
    utm_campaign LowCardinality(String) DEFAULT '',
    utm_content String DEFAULT '',
    utm_term String DEFAULT '',
    country LowCardinality(String) DEFAULT '',
    region LowCardinality(String) DEFAULT '',
    city String DEFAULT '',
    browser LowCardinality(String) DEFAULT '',
    browser_version LowCardinality(String) DEFAULT '',
    os LowCardinality(String) DEFAULT '',
    os_version LowCardinality(String) DEFAULT '',
    device_type LowCardinality(String) DEFAULT 'desktop',
    screen_size LowCardinality(String) DEFAULT '',
    page_title String DEFAULT '',
    hostname LowCardinality(String) DEFAULT '',
    tracker UInt8 DEFAULT 0,
    excluded_properties UInt8 DEFAULT 0,
    custom_data String DEFAULT '{}'
)
ENGINE = MergeTree()
PARTITION BY toYYYYMM(timestamp)
ORDER BY (website_id, timestamp, visitor_id);

CREATE TABLE IF NOT EXISTS tidemeter_analytics.sessions (
    id String,
    website_id UUID,
    visitor_id String,
    started_at DateTime('UTC'),
    ended_at DateTime('UTC'),
    duration UInt32 DEFAULT 0,
    entry_page String DEFAULT '/',
    exit_page String DEFAULT '/',
    pageviews UInt32 DEFAULT 1,
    events UInt32 DEFAULT 0,
    is_bounce UInt8 DEFAULT 1,
    referrer_domain LowCardinality(String) DEFAULT '',
    referrer_path String DEFAULT '',
    utm_source LowCardinality(String) DEFAULT '',
    utm_medium LowCardinality(String) DEFAULT '',
    utm_campaign LowCardinality(String) DEFAULT '',
    country LowCardinality(String) DEFAULT '',
    region LowCardinality(String) DEFAULT '',
    city String DEFAULT '',
    browser LowCardinality(String) DEFAULT '',
    os LowCardinality(String) DEFAULT '',
    device_type LowCardinality(String) DEFAULT 'desktop',
    screen_size LowCardinality(String) DEFAULT '',
    sign Int8 DEFAULT 1
)
ENGINE = CollapsingMergeTree(sign)
PARTITION BY toYYYYMM(started_at)
ORDER BY (website_id, started_at, id);

CREATE TABLE IF NOT EXISTS tidemeter_analytics.visitor_identities (
    id UUID DEFAULT generateUUIDv4(),
    website_id UUID,
    visitor_id String,
    user_id String,
    linked_at DateTime('UTC') DEFAULT now()
)
ENGINE = ReplacingMergeTree(linked_at)
ORDER BY (website_id, visitor_id, user_id);
