import { createClient, type ClickHouseClient } from "@clickhouse/client";
import type {
  AnalyticsRepository,
  PageEvent,
  Session,
  StatsQuery,
  StatsFilter,
  StatsResult,
  TrackingStatus,
  TimeSeriesResult,
  TimeInterval,
  BreakdownResult,
  BreakdownProperty,
  DateRange,
  VisitorSegment,
  VisitorSummary,
  VisitorListResult,
  VisitorProfileResult,
  VisitorSession,
  VisitorDevice,
  ActivityHeatmapPoint,
  JourneyStep,
  FunnelQuery,
  FunnelResult,
  GoalDefinition,
  GoalQuery,
  GoalProperty,
  GoalOptions,
  GoalResult,
  GoalSession,
  RetentionQuery,
  RetentionResult,
} from "../types.js";
import { buildBreakdown, type BreakdownRow } from "../breakdown.ts";
import { channelRules } from "../channels.ts";
import { buildFunnelResult, selectFunnelVisit } from "../funnel.ts";
import {
  buildGoalProperties,
  type GoalPropertyRow,
} from "../goal-properties.ts";
import {
  buildGoalOptions,
  buildGoalResult,
  type GoalOptionRow,
  type GoalRow,
} from "../goals.ts";
import { buildRetention, type RetentionRow } from "../retention.ts";

interface ClickHouseConfig {
  url: string;
  database: string;
  username: string;
  password: string;
}

// Payload uses numeric website IDs. Keep existing UUIDs and the ClickHouse schema intact.
function websiteUUID(id: string): string {
  return /^\d+$/.test(id)
    ? `00000000-0000-0000-0000-${id.padStart(12, "0")}`
    : id;
}

function rangeParams(websiteId: string, dateRange: DateRange) {
  return {
    websiteId: websiteUUID(websiteId),
    from: Math.floor(dateRange.from.getTime() / 1000),
    to: Math.floor(dateRange.to.getTime() / 1000),
    fromMillis: dateRange.from.getTime(),
    toMillis: dateRange.to.getTime(),
  };
}

// Use the indexed timestamp to narrow the scan, then split the edge seconds
// at the exact millisecond so adjacent reporting periods cannot overlap.
const eventRange = `e.timestamp BETWEEN {from:DateTime} AND {to:DateTime}
  AND toInt64(e.timestamp) * 1000 + e.millisecond BETWEEN {fromMillis:Int64} AND {toMillis:Int64}`;

function goalMatch(goal: GoalDefinition, parameter = "goal") {
  const value = `{${parameter}:String}`;
  return goal.type === "event"
    ? `e.event_name = ${value}`
    : `e.event_name = 'pageview' AND e.url_path = ${value}`;
}

const sessionSource = `multiIf(
  utm_source != '', utm_source,
  referrer_domain != '' AND lower(referrer_domain) != {domain:String}
    AND NOT endsWith(lower(referrer_domain), concat('.', {domain:String})),
  referrer_domain, '')`;

const channelCases = channelRules.map(([field, label, patterns]) => {
  const value = field === "medium" ? "utm_medium" : sessionSource;
  // Compile each fixed list into one RE2 match instead of testing every
  // domain against every session. Only the two LIKE wildcards are special.
  const pattern = patterns
    .join("|")
    .replaceAll(".", "[.]")
    .replaceAll("%", ".*")
    .replaceAll("_", ".");
  return `WHEN match(lower(trim(${value})), '^(${pattern})$') THEN '${label}'`;
});
const channel = `CASE ${channelCases.join("\n  ")}
  WHEN ${sessionSource} != '' THEN 'Referral' ELSE 'Direct / unknown' END`;

// All copies of a link agree even before ReplacingMergeTree merges them.
// Exclude shared daily IDs before comparing accounts or filtering events.
const identifiedVisitors = `
  SELECT visitor_id, min(user_id) AS account_id
  FROM visitor_identities
  WHERE website_id = {websiteId:UUID}
  GROUP BY visitor_id
  HAVING min(user_id) = max(user_id) AND trimBoth(min(user_id)) != ''
`;

// Active visits can span hours, but anonymous IDs rotate at UTC midnight.
// Read full edge days for attribution and count only in-range matches below.
function sessionQuery({
  byVisitor = false,
  allTime = false,
  pageviewFilter = "",
  hitFilter = "",
} = {}) {
  const range = allTime
    ? ""
    : `
      AND e.timestamp >= toStartOfInterval({from:DateTime}, INTERVAL 1 DAY, 'UTC')
      AND e.timestamp < toStartOfInterval({to:DateTime}, INTERVAL 1 DAY, 'UTC') + INTERVAL 1 DAY`;
  const visitor = byVisitor
    ? "AND e.visitor_id IN ({visitorIds:Array(String)})"
    : "";
  return `
    WITH
      toInt64(e.timestamp) * 1000 + e.millisecond AS event_ms,
      (event_ms, e.id) AS event_order
    SELECT
      e.session_id AS id,
      e.visitor_id AS visitor_id,
      min(e.timestamp) AS started_at,
      min(event_ms) AS started_ms,
      max(e.timestamp) AS ended_at,
      toUInt32(intDiv(max(event_ms) - min(event_ms), 1000)) AS duration,
      toUInt32(countIf(e.event_name = 'pageview')) AS pageviews,
      toUInt32(countIf(e.event_name != 'pageview')) AS events,
      ${pageviewFilter ? `countIf(${pageviewFilter}) AS matching_views,` : ""}
      ${pageviewFilter && hitFilter ? `minIf(event_ms, ${pageviewFilter}) AS first_view_ms,` : ""}
      ${hitFilter ? `countIf(${hitFilter}) AS hits,` : ""}
      count() = 1 AS is_bounce,
      argMin(e.url_path, event_order) AS entry_page,
      argMax(e.url_path, event_order) AS exit_page,
      argMin(e.referrer_domain, event_order) AS referrer_domain,
      argMin(e.utm_source, event_order) AS utm_source,
      argMin(e.utm_medium, event_order) AS utm_medium,
      argMin(e.utm_campaign, event_order) AS utm_campaign,
      argMin(e.country, event_order) AS country,
      argMin(e.region, event_order) AS region,
      argMin(e.city, event_order) AS city,
      argMin(e.browser, event_order) AS browser,
      argMin(e.os, event_order) AS os,
      argMin(e.device_type, event_order) AS device_type,
      argMin(e.screen_size, event_order) AS screen_size
    FROM page_events AS e
    WHERE e.website_id = {websiteId:UUID}
      ${range}
      ${visitor}
    GROUP BY e.session_id, e.visitor_id`;
}

export class ClickHouseAnalyticsRepository implements AnalyticsRepository {
  private client: ClickHouseClient;
  private database: string;

  constructor(config: ClickHouseConfig) {
    this.database = config.database;
    this.client = createClient({
      url: config.url,
      database: config.database,
      username: config.username,
      password: config.password,
    });
  }

  async initialize(): Promise<void> {
    // Schema creation is handled by clickhouse-migrations in onInit.
    // This method ensures the database exists as a safety net.
    await this.client.command({
      query: `CREATE DATABASE IF NOT EXISTS ${this.database}`,
    });
  }

  async close(): Promise<void> {
    await this.client.close();
  }

  async deleteAnalyticsBefore(websiteId: string | null, before: Date) {
    const site = websiteId === null ? "" : "AND website_id = {websiteId:UUID}";
    // Include the legacy sessions table even though current reports group events.
    for (const [table, column] of [
      ["page_events", "timestamp"],
      ["sessions", "started_at"],
      ["visitor_identities", "linked_at"],
    ]) {
      await this.client.command({
        query: `ALTER TABLE ${table} DELETE WHERE ${column} < {before:DateTime} ${site} SETTINGS mutations_sync = 1`,
        query_params: {
          before: Math.floor(before.getTime() / 1000),
          ...(websiteId === null ? {} : { websiteId: websiteUUID(websiteId) }),
        },
      });
    }
  }

  private buildFilterClause(
    filters?: StatsFilter[],
    table: "page_events" | "sessions" = "page_events",
  ): { clause: string; params: Record<string, unknown> } {
    if (!filters || filters.length === 0) return { clause: "", params: {} };

    const eventColumns: Record<string, string> = {
      url_path: "url_path",
      referrer_domain: "referrer_domain",
      country: "country",
      region: "region",
      city: "city",
      browser: "browser",
      browser_version: "browser_version",
      os: "os",
      os_version: "os_version",
      device_type: "device_type",
      screen_size: "screen_size",
      utm_source: "utm_source",
      utm_medium: "utm_medium",
      utm_campaign: "utm_campaign",
      utm_content: "utm_content",
      utm_term: "utm_term",
      page_title: "page_title",
      hostname: "hostname",
    };

    const sessionColumns: Record<string, string> = {
      entry_page: "entry_page",
      exit_page: "exit_page",
      channel,
    };

    const columns = table === "sessions" ? sessionColumns : eventColumns;
    const parts: string[] = [];
    const params: Record<string, unknown> = {};

    filters
      .filter((f) => Object.hasOwn(columns, f.property))
      .forEach((f, idx) => {
        const col =
          table === "page_events"
            ? `e.${columns[f.property]}`
            : columns[f.property];
        const name = `${table}_flt_${idx}`;
        switch (f.operator) {
          case "eq":
            parts.push(`AND ${col} = {${name}:String}`);
            params[name] = f.value;
            break;
          case "neq":
            parts.push(`AND ${col} != {${name}:String}`);
            params[name] = f.value;
            break;
          case "contains":
            parts.push(`AND ${col} LIKE {${name}:String}`);
            params[name] = `%${escapeLikePattern(f.value)}%`;
            break;
          default:
            parts.push(`AND ${col} = {${name}:String}`);
            params[name] = f.value;
        }
      });

    return { clause: parts.join("\n          "), params };
  }

  async insertEvent(event: PageEvent): Promise<void> {
    await this.insertEvents([event]);
  }

  async insertEvents(events: PageEvent[]): Promise<void> {
    if (events.length === 0) return;

    const rows = events.map((e) => ({
      website_id: websiteUUID(e.websiteId),
      session_id: e.sessionId,
      visitor_id: e.visitorId,
      timestamp: Math.floor(e.timestamp.getTime() / 1000),
      millisecond: e.timestamp.getUTCMilliseconds(),
      event_name: e.eventName,
      url_path: e.urlPath,
      url_query: e.urlQuery || "",
      referrer_path: e.referrerPath || "",
      referrer_domain: e.referrerDomain || "",
      utm_source: e.utmSource || "",
      utm_medium: e.utmMedium || "",
      utm_campaign: e.utmCampaign || "",
      utm_content: e.utmContent || "",
      utm_term: e.utmTerm || "",
      country: e.country || "",
      region: e.region || "",
      city: e.city || "",
      browser: e.browser || "",
      browser_version: e.browserVersion || "",
      os: e.os || "",
      os_version: e.osVersion || "",
      device_type: e.deviceType || "desktop",
      screen_size: e.screenSize || "",
      page_title: e.pageTitle || "",
      hostname: e.hostname || "",
      custom_data: JSON.stringify(e.customData || {}),
      tracker: e.tracker ? 1 : 0,
      excluded_properties: e.excludedProperties ?? 0,
    }));

    await this.client.insert({
      table: "page_events",
      values: rows,
      format: "JSONEachRow",
    });
  }

  async upsertSession(session: Session): Promise<void> {
    // CollapsingMergeTree: insert with sign=-1 to cancel old, sign=1 for new
    await this.client.insert({
      table: "sessions",
      values: [
        {
          id: session.id,
          website_id: websiteUUID(session.websiteId),
          visitor_id: session.visitorId,
          started_at: Math.floor(session.startedAt.getTime() / 1000),
          ended_at: Math.floor(session.endedAt.getTime() / 1000),
          duration: session.duration,
          entry_page: session.entryPage,
          exit_page: session.exitPage,
          pageviews: session.pageviews,
          events: session.events,
          is_bounce: session.isBounce ? 1 : 0,
          referrer_domain: session.referrerDomain,
          referrer_path: session.referrerPath,
          utm_source: session.utmSource,
          utm_medium: session.utmMedium,
          utm_campaign: session.utmCampaign,
          country: session.country,
          region: session.region,
          city: session.city,
          browser: session.browser,
          os: session.os,
          device_type: session.deviceType,
          screen_size: session.screenSize,
          sign: 1,
        },
      ],
      format: "JSONEachRow",
    });
  }

  private reportScope(
    { websiteId, dateRange, filters, domain }: StatsQuery,
    goalFilter = "",
  ) {
    const events = this.buildFilterClause(filters);
    const sessions = this.buildFilterClause(filters, "sessions");
    const pageviewFilter = `e.event_name = 'pageview' AND ${eventRange} ${events.clause}`;

    // Apply session filters to the full visit, including the entry event.
    const sessionFilter = sessions.clause
      ? `AND e.session_id IN (SELECT id FROM (${sessionQuery()}) WHERE 1 ${sessions.clause})`
      : "";
    return {
      pageviews: `SELECT * FROM page_events AS e
        WHERE e.website_id = {websiteId:UUID} AND ${pageviewFilter} ${sessionFilter}`,
      visits: `SELECT * FROM (${sessionQuery({ pageviewFilter, hitFilter: goalFilter })})
        WHERE matching_views > 0 ${sessions.clause}`,
      params: {
        ...rangeParams(websiteId, dateRange),
        domain: domain?.trim().toLowerCase() ?? "",
        ...events.params,
        ...sessions.params,
      },
    };
  }

  async getStats(query: StatsQuery): Promise<StatsResult> {
    const scope = this.reportScope(query);
    const result = await this.client.query({
      query: `
        SELECT
          uniq(visitor_id) AS visitors,
          sum(matching_views) AS matched_pageviews,
          count() AS sessions,
          avgOrDefault(duration) AS avg_duration,
          avgOrDefault(is_bounce) AS bounce_rate,
          avgOrDefault(pageviews) AS views_per_visit
        FROM (${scope.visits})
      `,
      query_params: scope.params,
      format: "JSONEachRow",
    });

    const [row] = await result.json<{
      visitors: string;
      matched_pageviews: string;
      sessions: string;
      avg_duration: number;
      bounce_rate: number;
      views_per_visit: number;
    }>();

    return {
      visitors: Number(row.visitors),
      pageviews: Number(row.matched_pageviews),
      sessions: Number(row.sessions),
      bounceRate: row.bounce_rate,
      avgDuration: row.avg_duration,
      viewsPerVisit: row.views_per_visit,
    };
  }

  async getTimeSeries(
    query: StatsQuery,
    interval: TimeInterval,
  ): Promise<TimeSeriesResult> {
    const scope = this.reportScope(query);

    const truncFn =
      interval === "hour"
        ? "toStartOfHour(timestamp)"
        : interval === "day"
          ? "toDate(timestamp)"
          : interval === "week"
            ? "toMonday(timestamp)"
            : "toStartOfMonth(timestamp)";

    const result = await this.client.query({
      query: `
        SELECT
          ${truncFn} as date,
          uniq(visitor_id) as visitors,
          count() as pageviews,
          uniq(session_id) as sessions
        FROM (${scope.pageviews})
        GROUP BY date
        ORDER BY date
      `,
      query_params: scope.params,
      format: "JSONEachRow",
    });

    const rows = await result.json<{
      date: string;
      visitors: string;
      pageviews: string;
      sessions: string;
    }>();

    return {
      interval,
      data: rows.map((row) => ({
        date: row.date,
        visitors: Number(row.visitors),
        pageviews: Number(row.pageviews),
        sessions: Number(row.sessions),
      })),
    };
  }

  async getBreakdown(
    query: StatsQuery,
    property: BreakdownProperty,
    limit = 10,
  ): Promise<BreakdownResult> {
    const scope = this.reportScope(query);
    const bySession =
      property === "entry_page" ||
      property === "exit_page" ||
      property === "channel";
    const column = property === "channel" ? channel : property;
    const result = await this.client.query({
      query: `
        SELECT
          ${column} as value,
          uniq(visitor_id) as visitors,
          ${property === "channel" ? "sum(matching_views)" : "count()"} as pageviews
        FROM (${bySession ? scope.visits : scope.pageviews})
        WHERE value != ''
        GROUP BY value
        ORDER BY visitors DESC
        LIMIT {limit:UInt32}
      `,
      query_params: { ...scope.params, limit },
      format: "JSONEachRow",
    });

    return buildBreakdown(property, await result.json<BreakdownRow>());
  }

  async getGoalOptions({
    websiteId,
    dateRange,
  }: StatsQuery): Promise<GoalOptions> {
    const result = await this.client.query({
      query: `
        SELECT if(event_name = 'pageview', 'pages', 'events') AS kind,
          if(event_name = 'pageview', url_path, event_name) AS value
        FROM page_events AS e
        WHERE e.website_id = {websiteId:UUID} AND ${eventRange}
          AND event_name NOT IN ('identify', '')
        GROUP BY kind, value ORDER BY count() DESC, value
        LIMIT 50 BY kind
      `,
      query_params: rangeParams(websiteId, dateRange),
      format: "JSONEachRow",
    });
    return buildGoalOptions(await result.json<GoalOptionRow>());
  }

  async countGoalCompletions(
    websiteId: string,
    dateRange: DateRange,
    goals: GoalDefinition[],
  ): Promise<number[]> {
    if (!goals.length) return [];
    const params: Record<string, string> = {};
    const counts = goals.map((goal, i) => {
      const key = `goal_${i}`;
      params[key] = goal.value;
      return `countIf(${goalMatch(goal, key)})`;
    });
    const result = await this.client.query({
      query: `
        SELECT [${counts.join(", ")}] AS counts
        FROM page_events AS e
        WHERE e.website_id = {websiteId:UUID} AND ${eventRange}
      `,
      query_params: { ...rangeParams(websiteId, dateRange), ...params },
      format: "JSONEachRow",
    });
    const [row] = await result.json<{ counts: string[] }>();
    return row.counts.map(Number);
  }

  private goalScope(query: GoalQuery) {
    // Choose the bucket after grouping. A later completion in the report
    // still belongs to the first pageview that matched the filters.
    const scope = this.reportScope(
      query,
      `${eventRange} AND ${goalMatch(query.goal)}`,
    );
    const range = query.firstViewRange;
    return {
      visits: `SELECT *, coalesce(nullIf(${sessionSource}, ''), 'Direct / unknown') AS goal_source
        FROM (${scope.visits})
        ${range ? "WHERE first_view_ms BETWEEN {firstFrom:Int64} AND {firstTo:Int64}" : ""}`,
      params: {
        ...scope.params,
        goal: query.goal.value,
        ...(range && {
          firstFrom: range.from.getTime(),
          firstTo: range.to.getTime(),
        }),
      },
    };
  }

  async getGoalReport(query: GoalQuery): Promise<GoalResult> {
    const scope = this.goalScope(query);
    const { trend } = query;
    const extraDimensions = trend
      ? `('trend', toString(least({lastIndex:Int64},
           intDiv(first_view_ms - {fromMillis:Int64}, {intervalMs:Int64})))),
         ('contributions', goal_source),`
      : "";
    const result = await this.client.query({
      query: `
        SELECT breakdown.1 AS dimension, breakdown.2 AS value,
          count() AS sessions, countIf(hits > 0) AS converted, sum(hits) AS completions
        FROM (${scope.visits})
        ARRAY JOIN [
          ('summary', ''),
          ('sources', goal_source),
          ${extraDimensions}
          ('channels', ${channel}),
          ('campaigns', if(utm_campaign = '', 'No campaign', utm_campaign)),
          ('entryPages', if(entry_page = '', 'Unknown', entry_page))
        ] AS breakdown
        GROUP BY dimension, value
        HAVING dimension != 'contributions' OR completions > 0
        ORDER BY if(dimension = 'trend', toUInt64OrZero(value), 0), sessions DESC, value
        -- Keep every bucket and contributing source in its own limit group.
        LIMIT 10 BY dimension, if(dimension IN ('trend', 'contributions'), value, '')
      `,
      query_params: {
        ...scope.params,
        ...(trend && {
          intervalMs: trend.intervalMs,
          lastIndex: trend.count - 1,
        }),
      },
      format: "JSONEachRow",
    });
    return buildGoalResult(await result.json<GoalRow>());
  }

  async getGoalSessions(
    query: GoalQuery,
    source?: string,
  ): Promise<GoalSession[]> {
    const scope = this.goalScope(query);
    const result = await this.client.query({
      query: `
        SELECT visitor_id AS visitorId, id AS sessionId, first_view_ms AS firstView,
          goal_source AS source, if(entry_page = '', 'Unknown', entry_page) AS entryPage,
          hits AS completions
        FROM (${scope.visits})
        WHERE hits > 0 ${source === undefined ? "" : "AND goal_source = {source:String}"}
        ORDER BY first_view_ms DESC, id, visitor_id
        LIMIT 20
      `,
      query_params: {
        ...scope.params,
        ...(source !== undefined && { source }),
      },
      format: "JSONEachRow",
    });
    const rows = await result.json<
      Omit<GoalSession, "completions"> & { completions: string }
    >();
    return rows.map((row) => ({
      ...row,
      firstView: new Date(Number(row.firstView)).toISOString(),
      completions: Number(row.completions),
    }));
  }

  async getGoalProperties(
    query: GoalQuery,
    allowed: string[],
  ): Promise<GoalProperty[]> {
    if (query.goal.type !== "event" || !allowed.length) return [];

    const scope = this.reportScope(query);
    const result = await this.client.query({
      query: `
        SELECT property.1 AS name,
          if(JSONType(property.2) = 'String', JSONExtractString(property.2), property.2) AS value,
          count() AS completions, sum(count()) OVER (PARTITION BY name) AS total
        FROM page_events AS e
        ARRAY JOIN JSONExtractKeysAndValuesRaw(e.custom_data) AS property
        WHERE e.website_id = {websiteId:UUID} AND ${eventRange}
          AND e.event_name = {goal:String}
          AND (e.session_id, e.visitor_id) IN (
            SELECT id, visitor_id FROM (${scope.visits})
          )
          AND has({allowed:Array(String)}, property.1)
          AND JSONType(property.2) IN ('String', 'Int64', 'UInt64', 'Double', 'Bool')
        GROUP BY name, value
        ORDER BY name, completions DESC, value
        LIMIT 10 BY name
      `,
      query_params: { ...scope.params, goal: query.goal.value, allowed },
      format: "JSONEachRow",
    });
    return buildGoalProperties(await result.json<GoalPropertyRow>());
  }

  async getActiveVisitors(websiteId: string, minutes = 5): Promise<number> {
    const result = await this.client.query({
      query: `
        SELECT uniq(visitor_id) as count
        FROM page_events
        WHERE website_id = {websiteId:UUID}
          AND timestamp >= now() - INTERVAL {minutes:UInt32} MINUTE
      `,
      query_params: { websiteId: websiteUUID(websiteId), minutes },
      format: "JSONEachRow",
    });

    const rows = await result.json<{ count: string }>();
    return Number(rows[0]?.count ?? 0);
  }

  async getTrackingStatus(
    websiteId: string,
    since: Date,
  ): Promise<TrackingStatus> {
    const result = await this.client.query({
      query: `
        WITH toInt64(timestamp) * 1000 + millisecond AS event_ms,
          event_ms >= {sinceMillis:Int64} AS recent
        SELECT
          maxOrNullIf(event_ms, event_name = 'pageview') AS last_pageview_ms,
          maxOrNullIf(event_ms, tracker = 1) AS last_tracker_ms,
          nullIf(argMaxIf(hostname, (event_ms, id),
            hostname != '' AND event_name != 'identify'), '') AS last_hostname,
          countIf(recent AND event_name NOT IN ('pageview', 'identify')) AS custom_events,
          sumIf(excluded_properties, recent) AS excluded_properties
        FROM page_events
        WHERE website_id = {websiteId:UUID}
      `,
      query_params: {
        websiteId: websiteUUID(websiteId),
        sinceMillis: since.getTime(),
      },
      format: "JSONEachRow",
    });
    const [row] = await result.json<{
      last_pageview_ms: string | null;
      last_tracker_ms: string | null;
      last_hostname: string | null;
      custom_events: string;
      excluded_properties: string;
    }>();
    const asDate = (ms: string | null) =>
      ms === null ? null : new Date(Number(ms));
    return {
      lastPageviewAt: asDate(row.last_pageview_ms),
      lastTrackerAt: asDate(row.last_tracker_ms),
      lastHostname: row.last_hostname,
      customEvents: Number(row.custom_events),
      excludedProperties: Number(row.excluded_properties),
    };
  }

  // ── User Journey Methods ─────────────────────────────────────────

  private async resolveIdentity(websiteId: string, visitorId: string) {
    const result = await this.client.query({
      query: `
        WITH identified AS (${identifiedVisitors})
        SELECT visitor_id, account_id FROM identified
        WHERE account_id IN (
          SELECT account_id FROM identified WHERE visitor_id = {visitorId:String}
        )
      `,
      query_params: { websiteId: websiteUUID(websiteId), visitorId },
      format: "JSONEachRow",
    });
    const rows = await result.json<{
      visitor_id: string;
      account_id: string;
    }>();
    return {
      visitorIds: rows.length ? rows.map((row) => row.visitor_id) : [visitorId],
      userId: rows[0]?.account_id,
    };
  }

  async linkVisitorIdentity(
    websiteId: string,
    visitorId: string,
    userId: string,
  ): Promise<void> {
    // ReplacingMergeTree deduplicates on ORDER BY (website_id, visitor_id, user_id)
    await this.client.insert({
      table: "visitor_identities",
      values: [
        {
          website_id: websiteUUID(websiteId),
          visitor_id: visitorId,
          user_id: userId,
          linked_at: Math.floor(Date.now() / 1000),
        },
      ],
      format: "JSONEachRow",
    });
  }

  private journeyScope(query: StatsQuery & VisitorSegment) {
    if (query.filters?.length) return this.reportScope(query);

    // Include a visit that was already active when the report began.
    const visits = `SELECT * FROM (${sessionQuery({ hitFilter: eventRange })}) WHERE hits > 0`;
    return { visits, params: rangeParams(query.websiteId, query.dateRange) };
  }

  async getVisitors(
    websiteId: string,
    dateRange: DateRange,
    page: number,
    pageSize: number,
    search?: string,
    segment?: VisitorSegment,
  ): Promise<VisitorListResult> {
    const offset = (page - 1) * pageSize;
    const query = { ...segment, websiteId, dateRange };
    const scope = this.journeyScope(query);
    const { funnel } = query;
    const params: Record<string, unknown> = { ...scope.params };
    let from = `FROM (${scope.visits}) WHERE 1`;
    if (search) {
      from += " AND visitor_id LIKE {search:String}";
      params.search = `%${escapeLikePattern(search)}%`;
    }
    if (funnel) {
      const levels = this.funnelLevels({ ...query, steps: funnel.steps });
      const operator = funnel.outcome === "reached" ? ">=" : "=";
      from += ` AND visitor_id IN (
        SELECT visitor_id FROM (${levels.sql}) WHERE level ${operator} {step:UInt32}
      )`;
      Object.assign(params, levels.params, { step: funnel.step });
    }

    // Count total distinct visitors
    const totalResult = await this.client.query({
      query: `SELECT uniqExact(visitor_id) as total ${from}`,
      query_params: params,
      format: "JSONEachRow",
    });
    const totalRows = await totalResult.json<{ total: string }>();
    const total = Number(totalRows[0]?.total ?? 0);

    // Get paginated visitor summaries from sessions
    const visitorsResult = await this.client.query({
      query: `
        SELECT
          visitor_id,
          min(started_at) as first_seen,
          max(ended_at) as last_seen,
          count() as total_sessions,
          sum(pageviews) as total_pageviews,
          sum(events) as total_events,
          avg(duration) as avg_duration,
          argMax(country, started_at) as last_country,
          argMax(city, started_at) as last_city,
          groupUniqArray(device_type) as devices,
          groupUniqArray(browser) as browsers,
          groupUniqArray(os) as operating_systems
        ${from}
        GROUP BY visitor_id
        ORDER BY max(ended_at) DESC, visitor_id
        LIMIT {pageSize:UInt32}
        OFFSET {offset:UInt32}
      `,
      query_params: { ...params, pageSize, offset },
      format: "JSONEachRow",
    });

    const visitors = await visitorsResult.json<{
      visitor_id: string;
      first_seen: string;
      last_seen: string;
      total_sessions: string;
      total_pageviews: string;
      total_events: string;
      avg_duration: string;
      last_country: string;
      last_city: string;
      devices: string[];
      browsers: string[];
      operating_systems: string[];
    }>();

    // Batch resolve userIds from visitor_identities
    const visitorIds = visitors.map((v) => v.visitor_id);
    const identityMap = new Map<string, string>();
    if (visitorIds.length > 0) {
      const identityResult = await this.client.query({
        query: `
          SELECT visitor_id, account_id AS user_id FROM (${identifiedVisitors})
          WHERE visitor_id IN ({visitorIds:Array(String)})
        `,
        query_params: { websiteId: websiteUUID(websiteId), visitorIds },
        format: "JSONEachRow",
      });
      const identityRows = await identityResult.json<{
        visitor_id: string;
        user_id: string;
      }>();
      for (const row of identityRows) {
        identityMap.set(row.visitor_id, row.user_id);
      }
    }

    const data: VisitorSummary[] = visitors.map((row) => ({
      visitorId: row.visitor_id,
      userId: identityMap.get(row.visitor_id),
      firstSeen: row.first_seen,
      lastSeen: row.last_seen,
      totalSessions: Number(row.total_sessions),
      totalPageviews: Number(row.total_pageviews),
      totalEvents: Number(row.total_events),
      avgSessionDuration: Number(row.avg_duration),
      lastCountry: row.last_country || "",
      lastCity: row.last_city || "",
      devices: (row.devices || []).filter(Boolean),
      browsers: (row.browsers || []).filter(Boolean),
      operatingSystems: (row.operating_systems || []).filter(Boolean),
    }));

    return { data, total, page, pageSize };
  }

  async getVisitorProfile(
    websiteId: string,
    visitorId: string,
    dateRange: DateRange,
    segment?: VisitorSegment,
  ): Promise<VisitorProfileResult | null> {
    const { visitorIds, userId } = await this.resolveIdentity(
      websiteId,
      visitorId,
    );

    const visitorParams = { websiteId: websiteUUID(websiteId), visitorIds };

    // Aggregated visitor summary from sessions
    const summaryResult = await this.client.query({
      query: `
        SELECT
          min(started_at) as first_seen,
          max(ended_at) as last_seen,
          count() as total_sessions,
          sum(pageviews) as total_pageviews,
          sum(events) as total_events,
          avg(duration) as avg_duration,
          argMax(country, started_at) as last_country,
          argMax(city, started_at) as last_city,
          groupUniqArray(device_type) as devices,
          groupUniqArray(browser) as browsers,
          groupUniqArray(os) as operating_systems
        FROM (${sessionQuery({ byVisitor: true, allTime: true })})
      `,
      query_params: visitorParams,
      format: "JSONEachRow",
    });

    const summaryRows = await summaryResult.json<{
      first_seen: string;
      last_seen: string;
      total_sessions: string;
      total_pageviews: string;
      total_events: string;
      avg_duration: string;
      last_country: string;
      last_city: string;
      devices: string[];
      browsers: string[];
      operating_systems: string[];
    }>();

    const row = summaryRows[0];
    if (!row || !row.first_seen || row.first_seen === "1970-01-01 00:00:00")
      return null;

    const visitor: VisitorSummary = {
      visitorId,
      userId,
      firstSeen: row.first_seen,
      lastSeen: row.last_seen,
      totalSessions: Number(row.total_sessions),
      totalPageviews: Number(row.total_pageviews),
      totalEvents: Number(row.total_events),
      avgSessionDuration: Number(row.avg_duration),
      lastCountry: row.last_country || "",
      lastCity: row.last_city || "",
      devices: (row.devices || []).filter(Boolean),
      browsers: (row.browsers || []).filter(Boolean),
      operatingSystems: (row.operating_systems || []).filter(Boolean),
    };

    // Device breakdown
    const deviceResult = await this.client.query({
      query: `
        SELECT
          device_type,
          browser,
          os,
          screen_size,
          count() as session_count,
          max(ended_at) as last_seen
        FROM (${sessionQuery({ byVisitor: true, allTime: true })})
        GROUP BY device_type, browser, os, screen_size
        ORDER BY session_count DESC
      `,
      query_params: visitorParams,
      format: "JSONEachRow",
    });

    const deviceRows = await deviceResult.json<{
      device_type: string;
      browser: string;
      os: string;
      screen_size: string;
      session_count: string;
      last_seen: string;
    }>();

    const devices: VisitorDevice[] = deviceRows.map((d) => ({
      deviceType: d.device_type,
      browser: d.browser,
      os: d.os,
      screenSize: d.screen_size,
      sessions: Number(d.session_count),
      lastSeen: d.last_seen,
    }));

    // Activity heatmap (day-of-week × hour)
    const heatmapResult = await this.client.query({
      query: `
        SELECT
          toDayOfWeek(timestamp, 0) as day_of_week,
          toHour(timestamp) as hour,
          count() as event_count
        FROM page_events
        WHERE website_id = {websiteId:UUID}
          AND visitor_id IN ({visitorIds:Array(String)})
          AND timestamp >= {from:DateTime}
          AND timestamp <= {to:DateTime}
        GROUP BY day_of_week, hour
      `,
      query_params: { ...rangeParams(websiteId, dateRange), visitorIds },
      format: "JSONEachRow",
    });

    const heatmapRows = await heatmapResult.json<{
      day_of_week: string;
      hour: string;
      event_count: string;
    }>();

    const activityHeatmap: ActivityHeatmapPoint[] = heatmapRows.map((h) => ({
      // toDayOfWeek with mode=0 returns 1=Monday..7=Sunday
      // PostgreSQL EXTRACT(DOW) returns 0=Sunday..6=Saturday
      // Convert: CH 7(Sun) -> 0, CH 1(Mon) -> 1, ... CH 6(Sat) -> 6
      dayOfWeek: Number(h.day_of_week) === 7 ? 0 : Number(h.day_of_week),
      hour: Number(h.hour),
      count: Number(h.event_count),
    }));

    // Recent sessions with journey
    const recentSessions = await this.getVisitorSessions(
      websiteId,
      visitorId,
      dateRange,
      20,
      segment,
    );

    return { visitor, devices, recentSessions, activityHeatmap };
  }

  async getVisitorSessions(
    websiteId: string,
    visitorId: string,
    dateRange: DateRange,
    limit = 50,
    segment?: VisitorSegment,
  ): Promise<VisitorSession[]> {
    const sessionId = segment?.sessionId;
    const visitorIds =
      segment?.funnel || sessionId !== undefined
        ? [visitorId]
        : (await this.resolveIdentity(websiteId, visitorId)).visitorIds;
    const scope = this.journeyScope({ ...segment, websiteId, dateRange });

    // Fetch sessions
    const sessionsResult = await this.client.query({
      query: `
        SELECT *
        FROM (${scope.visits})
        WHERE visitor_id IN ({visitorIds:Array(String)})
          ${sessionId !== undefined ? "AND id = {sessionId:String}" : ""}
        ORDER BY started_ms DESC
        LIMIT {limit:UInt32}
      `,
      query_params: {
        ...scope.params,
        visitorIds,
        ...(sessionId !== undefined && { sessionId }),
        limit: segment?.funnel ? 50 : limit,
      },
      format: "JSONEachRow",
    });

    const sessionRows = await sessionsResult.json<{
      id: string;
      started_at: string;
      ended_at: string;
      duration: number;
      entry_page: string;
      exit_page: string;
      pageviews: number;
      events: number;
      is_bounce: number;
      referrer_domain: string;
      utm_source: string;
      country: string;
      city: string;
      browser: string;
      os: string;
      device_type: string;
      screen_size: string;
    }>();

    if (sessionRows.length === 0) return [];

    // Fetch all page events for these sessions
    const sessionIds = sessionRows.map((s) => s.id);
    const eventsResult = await this.client.query({
      query: `
        SELECT
          session_id,
          toInt64(timestamp) * 1000 + millisecond AS timestamp_ms,
          event_name,
          url_path,
          page_title,
          referrer_path,
          custom_data
        FROM page_events
        WHERE website_id = {websiteId:UUID}
          AND visitor_id IN ({visitorIds:Array(String)})
          AND session_id IN ({sessionIds:Array(String)})
        ORDER BY timestamp ASC, millisecond ASC, id ASC
      `,
      query_params: {
        websiteId: websiteUUID(websiteId),
        visitorIds,
        sessionIds,
      },
      format: "JSONEachRow",
    });

    const allEvents = await eventsResult.json<{
      session_id: string;
      timestamp_ms: string;
      event_name: string;
      url_path: string;
      page_title: string;
      referrer_path: string;
      custom_data: string;
    }>();

    // Group events by session
    const eventsBySession = new Map<string, typeof allEvents>();
    for (const ev of allEvents) {
      const list = eventsBySession.get(ev.session_id) ?? [];
      list.push(ev);
      eventsBySession.set(ev.session_id, list);
    }

    // Build result with journey steps
    const visits = sessionRows.map((sess) => {
      const events = eventsBySession.get(sess.id) ?? [];

      const steps: JourneyStep[] = events.map((ev, i) => {
        const next = events[i + 1];
        const duration = next
          ? Math.round((Number(next.timestamp_ms) - Number(ev.timestamp_ms)) / 1000)
          : 0;

        let customData: Record<string, string | number | boolean> | undefined;
        try {
          const parsed = JSON.parse(ev.custom_data || "{}");
          if (Object.keys(parsed).length > 0) customData = parsed;
        } catch {
          // ignore invalid JSON
        }

        return {
          timestamp: new Date(Number(ev.timestamp_ms)).toISOString(),
          eventName: ev.event_name,
          urlPath: ev.url_path,
          pageTitle: ev.page_title,
          referrerPath: ev.referrer_path,
          duration,
          customData,
        };
      });

      return {
        sessionId: sess.id,
        startedAt: sess.started_at,
        endedAt: sess.ended_at,
        duration: sess.duration,
        entryPage: sess.entry_page,
        exitPage: sess.exit_page,
        pageviews: sess.pageviews,
        events: sess.events,
        isBounce: sess.is_bounce === 1,
        referrerDomain: sess.referrer_domain,
        utmSource: sess.utm_source,
        country: sess.country,
        city: sess.city,
        browser: sess.browser,
        os: sess.os,
        deviceType: sess.device_type,
        screenSize: sess.screen_size,
        steps,
      };
    });
    return segment?.funnel
      ? selectFunnelVisit(visits, dateRange, segment.funnel)
      : visits;
  }

  // ── Funnel Analysis ───────────────────────────────────────────────

  private funnelLevels(query: FunnelQuery) {
    const scope = this.reportScope(query);
    const visitFilter = query.filters?.length
      ? `AND (e.session_id, e.visitor_id) IN (SELECT id, visitor_id FROM (${scope.visits}))`
      : "";
    const stepParams: Record<string, string> = {};
    const stepConditions = query.steps.map((step, i) => {
      const name = `step_${i}`;
      stepParams[name] = step.matchValue;
      const value = `{${name}:String}`;
      const column = step.matchType === "url_path" ? "url_path" : "event_name";

      let match = `${column} = ${value}`;
      if (step.matchOperator === "contains") {
        match = `position(${column}, ${value}) > 0`;
      } else if (step.matchOperator === "starts_with") {
        match = `startsWith(${column}, ${value})`;
      }
      return step.matchType === "url_path"
        ? `event_name = 'pageview' AND ${match}`
        : match;
    });

    // Each event advances only the next expected step, even when two steps
    // have the same condition. ClickHouse arrays use one-based indexes.
    return {
      sql: `
        WITH [${stepConditions.join(", ")}] AS matches,
          (e.timestamp, e.millisecond, e.id) AS event_order
        SELECT e.visitor_id AS visitor_id,
          arrayFold((level, ev) -> level + ev.2[level + 1],
            arraySort(groupArray((event_order, matches))), toUInt64(0)) AS level
        FROM page_events AS e
        WHERE e.website_id = {websiteId:UUID} AND ${eventRange}
          AND has(matches, 1) ${visitFilter}
        GROUP BY e.visitor_id`,
      params: { ...scope.params, ...stepParams },
    };
  }

  async getFunnelResult(query: FunnelQuery): Promise<FunnelResult> {
    const { steps } = query;
    if (steps.length < 2) return buildFunnelResult([], []);

    const levels = this.funnelLevels(query);
    const result = await this.client.query({
      query: `SELECT level, count() as visitors FROM (${levels.sql}) GROUP BY level`,
      query_params: levels.params,
      format: "JSONEachRow",
    });

    const rows = await result.json<{ level: string; visitors: string }>();
    // A visitor who reached level N counts once toward each of the first N steps.
    const counts = new Array<number>(steps.length).fill(0);
    for (const { level, visitors } of rows) {
      for (let i = 0; i < Number(level); i++) {
        counts[i] += Number(visitors);
      }
    }
    return buildFunnelResult(steps, counts);
  }

  // ── Retention / Cohort Analysis ───────────────────────────────────

  async getRetention(query: RetentionQuery): Promise<RetentionResult> {
    const { granularity } = query;
    const scope = this.reportScope(query);
    const truncate =
      granularity === "day"
        ? "toDate"
        : granularity === "week"
          ? "toMonday"
          : "toStartOfMonth";

    const result = await this.client.query({
      query: `
        WITH activity AS (
          SELECT DISTINCT account_id, ${truncate}(timestamp, 'UTC') AS activity_period
          FROM (${scope.pageviews}) AS views
          INNER JOIN (${identifiedVisitors}) AS identified USING (visitor_id)
        ), cohorts AS (
          SELECT activity_period,
            min(activity_period) OVER (PARTITION BY account_id) AS cohort_start
          FROM activity
        )
        SELECT cohort_start, activity_period, count() AS visitors
        FROM cohorts
        GROUP BY cohort_start, activity_period
        ORDER BY cohort_start, activity_period
      `,
      query_params: scope.params,
      format: "JSONEachRow",
    });
    return buildRetention(query, await result.json<RetentionRow>());
  }
}

/** Escape ClickHouse LIKE wildcards so user input is treated literally inside a parameterized LIKE pattern. */
function escapeLikePattern(value: string): string {
  return value.replace(/[\\%_]/g, "\\$&");
}
