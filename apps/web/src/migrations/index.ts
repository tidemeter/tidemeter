import * as migration_20260405_190832 from './20260405_190832';
import * as migration_20260621_000000_websites_public_id from './20260621_000000_websites_public_id';
import * as migration_20261117_181635_payload_auth_security from './20261117_181635_payload_auth_security';
import * as migration_20261225_133808_website_excluded_ips from './20261225_133808_website_excluded_ips';
import * as migration_20261225_134919_website_privacy from './20261225_134919_website_privacy';
import * as migration_20261229_124024_website_primary_goal from './20261229_124024_website_primary_goal';
import * as migration_20261230_070327_website_saved_segments from './20261230_070327_website_saved_segments';
import * as migration_20261230_141551_report_subscriptions from './20261230_141551_report_subscriptions';
import * as migration_20261230_161014_website_chart_notes from './20261230_161014_website_chart_notes';

export const migrations = [
  {
    up: migration_20260405_190832.up,
    down: migration_20260405_190832.down,
    name: '20260405_190832',
  },
  {
    up: migration_20260621_000000_websites_public_id.up,
    down: migration_20260621_000000_websites_public_id.down,
    name: '20260621_000000_websites_public_id',
  },
  {
    up: migration_20261117_181635_payload_auth_security.up,
    down: migration_20261117_181635_payload_auth_security.down,
    name: '20261117_181635_payload_auth_security',
  },
  {
    up: migration_20261225_133808_website_excluded_ips.up,
    down: migration_20261225_133808_website_excluded_ips.down,
    name: '20261225_133808_website_excluded_ips',
  },
  {
    up: migration_20261225_134919_website_privacy.up,
    down: migration_20261225_134919_website_privacy.down,
    name: '20261225_134919_website_privacy',
  },
  {
    up: migration_20261229_124024_website_primary_goal.up,
    down: migration_20261229_124024_website_primary_goal.down,
    name: '20261229_124024_website_primary_goal',
  },
  {
    up: migration_20261230_070327_website_saved_segments.up,
    down: migration_20261230_070327_website_saved_segments.down,
    name: '20261230_070327_website_saved_segments',
  },
  {
    up: migration_20261230_141551_report_subscriptions.up,
    down: migration_20261230_141551_report_subscriptions.down,
    name: '20261230_141551_report_subscriptions',
  },
  {
    up: migration_20261230_161014_website_chart_notes.up,
    down: migration_20261230_161014_website_chart_notes.down,
    name: '20261230_161014_website_chart_notes'
  },
];
