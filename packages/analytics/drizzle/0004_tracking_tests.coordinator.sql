-- One short-lived, private test per owner and website, shared by all collectors.
CREATE TABLE analytics.tracking_tests (
  website_id VARCHAR(64) NOT NULL,
  user_id VARCHAR(64) NOT NULL,
  test_id VARCHAR(32) NOT NULL UNIQUE,
  expires_at TIMESTAMPTZ NOT NULL,
  events JSONB NOT NULL DEFAULT '[]',
  PRIMARY KEY (website_id, user_id)
);
