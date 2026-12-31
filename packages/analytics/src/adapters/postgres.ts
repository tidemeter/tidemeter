import { drizzle } from "drizzle-orm/postgres-js";
import type { PgColumn } from "drizzle-orm/pg-core";
import postgres from "postgres";
import {
  type SQL,
  eq,
  and,
  gte,
  lt,
  lte,
  sql,
  desc,
  asc,
  count,
  countDistinct,
  ne,
  like,
  or,
  inArray,
} from "drizzle-orm";
import { pageEvents, sessions, visitorIdentities } from "../schema/tables.js";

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
  VisitorListResult,
  VisitorSegment,
  VisitorSummary,
  VisitorSession,
  JourneyStep,
  ActivityHeatmapPoint,
  VisitorDevice,
  VisitorProfileResult,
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
import { buildBreakdown } from "../breakdown.ts";
import { channelRules } from "../channels.ts";
import { buildFunnelResult, matchesStep, selectFunnelVisit } from "../funnel.ts";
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

/** Escape LIKE wildcard characters so user input is treated literally. */
function escapeLike(value: string): string {
  return value.replace(/[%_\\]/g, "\\$&");
}

/** Summarize only the events in this flush. A session can span many flushes. */
export function summarizeSessions(events: PageEvent[]): Session[] {
  const groups = new Map<string, PageEvent[]>();
  for (const event of events) {
    const group = groups.get(event.sessionId);
    if (group) group.push(event);
    else groups.set(event.sessionId, [event]);
  }

  return Array.from(groups.values(), (group) => {
    group.sort((a, b) => a.timestamp.getTime() - b.timestamp.getTime());
    const first = group[0];
    const last = group[group.length - 1];
    const durationMs = last.timestamp.getTime() - first.timestamp.getTime();
    const pageviews = group.filter((e) => e.eventName === "pageview").length;
    return {
      id: first.sessionId,
      websiteId: first.websiteId,
      visitorId: first.visitorId,
      startedAt: first.timestamp,
      endedAt: last.timestamp,
      duration: Math.floor(durationMs / 1000),
      entryPage: first.urlPath,
      exitPage: last.urlPath,
      pageviews,
      events: group.length - pageviews,
      isBounce: group.length === 1,
      referrerDomain: first.referrerDomain,
      referrerPath: first.referrerPath,
      utmSource: first.utmSource,
      utmMedium: first.utmMedium,
      utmCampaign: first.utmCampaign,
      country: first.country,
      region: first.region,
      city: first.city,
      browser: first.browser,
      os: first.os,
      deviceType: first.deviceType,
      screenSize: first.screenSize,
    };
  });
}

// A late batch can contain the true first event, including its attribution.
function fromFirstEvent(column: PgColumn) {
  return sql`CASE WHEN excluded.started_at < ${sessions.startedAt}
    THEN excluded.${sql.identifier(column.name)} ELSE ${column} END`;
}

const sessionStart = sql`LEAST(${sessions.startedAt}, excluded.started_at)`;
const sessionEnd = sql`GREATEST(${sessions.endedAt}, excluded.ended_at)`;
const sessionUpdates = {
  startedAt: sessionStart,
  endedAt: sessionEnd,
  duration: sql`FLOOR(EXTRACT(EPOCH FROM ${sessionEnd} - ${sessionStart}))`,
  pageviews: sql`${sessions.pageviews} + excluded.pageviews`,
  events: sql`${sessions.events} + excluded.events`,
  // A conflict means the visit already had at least one event.
  isBounce: false,
  exitPage: sql`CASE WHEN excluded.ended_at >= ${sessions.endedAt}
    THEN excluded.exit_page ELSE ${sessions.exitPage} END`,
  entryPage: fromFirstEvent(sessions.entryPage),
  referrerDomain: fromFirstEvent(sessions.referrerDomain),
  referrerPath: fromFirstEvent(sessions.referrerPath),
  utmSource: fromFirstEvent(sessions.utmSource),
  utmMedium: fromFirstEvent(sessions.utmMedium),
  utmCampaign: fromFirstEvent(sessions.utmCampaign),
  country: fromFirstEvent(sessions.country),
  region: fromFirstEvent(sessions.region),
  city: fromFirstEvent(sessions.city),
  browser: fromFirstEvent(sessions.browser),
  os: fromFirstEvent(sessions.os),
  deviceType: fromFirstEvent(sessions.deviceType),
  screenSize: fromFirstEvent(sessions.screenSize),
};

const eventColumns = {
  url_path: pageEvents.urlPath,
  referrer_domain: pageEvents.referrerDomain,
  country: pageEvents.country,
  region: pageEvents.region,
  city: pageEvents.city,
  browser: pageEvents.browser,
  browser_version: pageEvents.browserVersion,
  os: pageEvents.os,
  os_version: pageEvents.osVersion,
  device_type: pageEvents.deviceType,
  screen_size: pageEvents.screenSize,
  utm_source: pageEvents.utmSource,
  utm_medium: pageEvents.utmMedium,
  utm_campaign: pageEvents.utmCampaign,
  utm_content: pageEvents.utmContent,
  utm_term: pageEvents.utmTerm,
  page_title: pageEvents.pageTitle,
  hostname: pageEvents.hostname,
};

function sessionSource(domain: string) {
  const site = domain.trim().toLowerCase();
  return sql<string>`CASE
    WHEN utm_source <> '' THEN utm_source
    WHEN referrer_domain <> '' AND lower(referrer_domain) <> ${site}
      AND lower(referrer_domain) NOT LIKE ${`%.${escapeLike(site)}`}
    THEN referrer_domain
    ELSE '' END`;
}

function sessionColumns(domain = "") {
  const source = sessionSource(domain);
  const rules = channelRules.map(([field, label, patterns]) => {
    const value = field === "medium" ? sessions.utmMedium : source;
    return sql`WHEN lower(trim(${value})) LIKE ANY (${sql.param(patterns)}::text[]) THEN ${label}`;
  });
  return {
    entry_page: sessions.entryPage,
    exit_page: sessions.exitPage,
    channel: sql<string>`CASE ${sql.join(rules, sql` `)}
      WHEN ${source} <> '' THEN 'Referral' ELSE 'Direct / unknown' END`,
  };
}

function goalMatch(goal: GoalDefinition) {
  return goal.type === "event"
    ? eq(pageEvents.eventName, goal.value)
    : and(
        eq(pageEvents.eventName, "pageview"),
        eq(pageEvents.urlPath, goal.value),
      );
}

function filtersFor(
  columns: Record<string, PgColumn | SQL>,
  filters: StatsFilter[] = [],
) {
  return filters
    .filter((f) => Object.hasOwn(columns, f.property))
    .map(({ property, operator, value }) => {
      const column = sql`${columns[property]}`;
      switch (operator) {
        case "neq":
          return ne(column, value);
        case "contains":
          return like(column, `%${escapeLike(value)}%`);
        default:
          return eq(column, value);
      }
    });
}

export class PostgresAnalyticsRepository implements AnalyticsRepository {
  private client: ReturnType<typeof postgres>;
  private db: ReturnType<typeof drizzle>;

  constructor(connectionUrl: string) {
    this.client = postgres(connectionUrl);
    this.db = drizzle(this.client);
  }

  async initialize(): Promise<void> {
    // Ensure analytics schema exists
    await this.client`CREATE SCHEMA IF NOT EXISTS analytics`;
  }

  async close(): Promise<void> {
    await this.client.end();
  }

  async deleteAnalyticsBefore(websiteId: string | null, before: Date) {
    const site = (column: PgColumn) =>
      websiteId === null ? undefined : eq(column, websiteId);

    await this.db.transaction(async (tx) => {
      await tx
        .delete(pageEvents)
        .where(and(site(pageEvents.websiteId), lt(pageEvents.timestamp, before)));
      await tx
        .delete(sessions)
        .where(and(site(sessions.websiteId), lt(sessions.startedAt, before)));
      await tx
        .delete(visitorIdentities)
        .where(
          and(
            site(visitorIdentities.websiteId),
            lt(visitorIdentities.linkedAt, before),
          ),
        );
    });
  }

  private eventRange({ websiteId, dateRange }: StatsQuery) {
    return and(
      eq(pageEvents.websiteId, websiteId),
      gte(pageEvents.timestamp, dateRange.from),
      lte(pageEvents.timestamp, dateRange.to),
    );
  }

  private pageviewWhere(query: StatsQuery) {
    const { websiteId, dateRange, filters } = query;
    const sessionFilters = filtersFor(sessionColumns(query.domain), filters);
    // A matching visit can start hours before the range, but no earlier
    // than the last UTC midnight, when anonymous IDs rotate.
    const firstDay = new Date(dateRange.from);
    firstDay.setUTCHours(0, 0, 0, 0);
    // DISTINCT keeps Postgres from reclassifying the full set for each pageview
    // when table statistics are stale (e.g. just after a bulk import).
    const sessionIds = sessionFilters.length
      ? this.db
          .selectDistinct({ id: sessions.id })
          .from(sessions)
          .where(
            and(
              eq(sessions.websiteId, websiteId),
              gte(sessions.startedAt, firstDay),
              lte(sessions.startedAt, dateRange.to),
              gte(sessions.endedAt, dateRange.from),
              ...sessionFilters,
            ),
          )
      : null;
    return and(
      this.eventRange(query),
      eq(pageEvents.eventName, "pageview"),
      ...filtersFor(eventColumns, filters),
      sessionIds ? inArray(pageEvents.sessionId, sessionIds) : undefined,
    );
  }

  // Group before joining so several matching pageviews never weight a visit twice.
  private matchingVisits(query: StatsQuery) {
    return this.db
      .select({
        sessionId: pageEvents.sessionId,
        visitorId: pageEvents.visitorId,
        views: count().as("matching_views"),
      })
      .from(pageEvents)
      .where(this.pageviewWhere(query))
      .groupBy(pageEvents.sessionId, pageEvents.visitorId)
      .as("matches");
  }

  async insertEvent(event: PageEvent): Promise<void> {
    await this.insertEvents([event]);
  }

  async insertEvents(events: PageEvent[]): Promise<void> {
    if (events.length === 0) return;
    const rows = events.map((e) => this.mapEventToRow(e));
    // Take session row locks in the same order across concurrent flushes.
    const summaries = summarizeSessions(events).sort((a, b) =>
      a.id.localeCompare(b.id),
    );

    // A retry can contain up to 10,000 events. Bound the number of bind
    // parameters per statement, but commit or roll back the entire flush.
    const batchSize = 1000;
    await this.db.transaction(async (tx) => {
      for (let i = 0; i < rows.length; i += batchSize) {
        await tx.insert(pageEvents).values(rows.slice(i, i + batchSize));
      }
      for (let i = 0; i < summaries.length; i += batchSize) {
        await tx
          .insert(sessions)
          .values(summaries.slice(i, i + batchSize))
          .onConflictDoUpdate({
            target: sessions.id,
            set: sessionUpdates,
            setWhere: sql`${sessions.websiteId} = excluded.website_id
              AND ${sessions.visitorId} = excluded.visitor_id`,
          });
      }
    });
  }

  async upsertSession(session: Session): Promise<void> {
    await this.db
      .insert(sessions)
      .values(session)
      .onConflictDoUpdate({
        target: sessions.id,
        set: {
          endedAt: session.endedAt,
          duration: session.duration,
          exitPage: session.exitPage,
          pageviews: session.pageviews,
          events: session.events,
          isBounce: session.isBounce,
        },
      });
  }

  async getStats(query: StatsQuery): Promise<StatsResult> {
    const matches = this.matchingVisits(query);
    const [row] = await this.db
      .select({
        visitors: countDistinct(matches.visitorId),
        pageviews: sql`sum(${matches.views})`,
        sessions: count(),
        bounceRate: sql`avg(${sessions.isBounce}::int)`,
        avgDuration: sql`avg(${sessions.duration})`,
        viewsPerVisit: sql`avg(${sessions.pageviews})`,
      })
      .from(matches)
      // Preserve historical pageview counts even before a session backfill.
      .leftJoin(
        sessions,
        and(
          eq(sessions.websiteId, query.websiteId),
          eq(sessions.id, matches.sessionId),
        ),
      );

    return {
      visitors: row.visitors,
      pageviews: Number(row.pageviews ?? 0),
      sessions: row.sessions,
      bounceRate: Number(row.bounceRate ?? 0),
      avgDuration: Number(row.avgDuration ?? 0),
      viewsPerVisit: Number(row.viewsPerVisit ?? 0),
    };
  }

  async getTimeSeries(
    query: StatsQuery,
    interval: TimeInterval,
  ): Promise<TimeSeriesResult> {
    // Chart notes and ClickHouse use UTC dates regardless of the database timezone.
    const unit = ["hour", "day", "week"].includes(interval)
      ? interval
      : "month";
    const truncFn = sql`date_trunc(${unit}, ${pageEvents.timestamp} AT TIME ZONE 'UTC')`;

    const result = await this.db
      .select({
        date: truncFn.as("date"),
        visitors: countDistinct(pageEvents.visitorId),
        pageviews: count(),
        sessions: countDistinct(pageEvents.sessionId),
      })
      .from(pageEvents)
      .where(this.pageviewWhere(query))
      .groupBy(sql`date`)
      .orderBy(sql`date`);

    return {
      interval,
      data: result.map((row) => ({
        date: `${row.date}+00`,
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
    if (
      property === "entry_page" ||
      property === "exit_page" ||
      property === "channel"
    ) {
      return this.getSessionBreakdown(query, property, limit);
    }

    const column = eventColumns[property];
    const result = await this.db
      .select({
        value: column,
        visitors: countDistinct(pageEvents.visitorId),
        pageviews: count(),
      })
      .from(pageEvents)
      .where(and(this.pageviewWhere(query), ne(column, "")))
      .groupBy(column)
      .orderBy(desc(countDistinct(pageEvents.visitorId)))
      .limit(limit);

    return buildBreakdown(property, result);
  }

  private async getSessionBreakdown(
    query: StatsQuery,
    property: "entry_page" | "exit_page" | "channel",
    limit: number,
  ): Promise<BreakdownResult> {
    const column = sql<string>`${sessionColumns(query.domain)[property]}`;
    const matches = this.matchingVisits(query);
    const result = await this.db
      .select({
        value: column,
        visitors: countDistinct(sessions.visitorId),
        pageviews:
          property === "channel" ? sql<string>`sum(${matches.views})` : count(),
      })
      .from(sessions)
      .innerJoin(matches, eq(sessions.id, matches.sessionId))
      .where(
        and(
          eq(sessions.websiteId, query.websiteId),
          property === "channel" ? undefined : ne(column, ""),
        ),
      )
      // Reuse the selected expression, including its bound channel parameters.
      .groupBy(sql`1`)
      .orderBy(desc(countDistinct(sessions.visitorId)))
      .limit(limit);

    return buildBreakdown(property, result);
  }

  async getGoalOptions(query: StatsQuery): Promise<GoalOptions> {
    const rows = await this.db.execute<GoalOptionRow>(sql`
      WITH choices AS (
        SELECT CASE WHEN event_name = 'pageview' THEN 'pages' ELSE 'events' END AS kind,
          CASE WHEN event_name = 'pageview' THEN url_path ELSE event_name END AS value
        FROM ${pageEvents}
        WHERE ${this.eventRange(query)} AND event_name NOT IN ('identify', '')
      ), ranked AS (
        SELECT kind, value, row_number() OVER (
          PARTITION BY kind ORDER BY count(*) DESC, value COLLATE "C"
        ) AS position
        FROM choices GROUP BY kind, value
      )
      SELECT kind, value FROM ranked WHERE position <= 50 ORDER BY kind, position
    `);
    return buildGoalOptions(rows);
  }

  async countGoalCompletions(
    websiteId: string,
    dateRange: DateRange,
    goals: GoalDefinition[],
  ): Promise<number[]> {
    if (!goals.length) return [];
    const counts = goals.map(
      (goal) => sql`count(*) FILTER (WHERE ${goalMatch(goal)})`,
    );
    const [row] = await this.db.execute<{ counts: string[] }>(sql`
      SELECT ARRAY[${sql.join(counts, sql`, `)}] AS counts
      FROM ${pageEvents}
      WHERE ${this.eventRange({ websiteId, dateRange })}
    `);
    return row.counts.map(Number);
  }

  // Assign each visit to its first matching pageview. A selected bucket filters
  // those visits only after counting all completions in the full report range.
  private goalVisits(query: GoalQuery) {
    const range = query.firstViewRange;
    const eligible = range
      ? sql`first_view BETWEEN ${range.from.toISOString()} AND ${range.to.toISOString()}`
      : sql`first_view IS NOT NULL`;

    return sql`
      SELECT matched.*, sessions.id AS available_session,
        coalesce(nullif(${sessionSource(query.domain)}, ''), 'Direct / unknown') AS source,
        ${sessionColumns(query.domain).channel} AS channel,
        coalesce(nullif(utm_campaign, ''), 'No campaign') AS campaign,
        coalesce(nullif(entry_page, ''), 'Unknown') AS entry_page
      FROM (
        SELECT session_id, visitor_id,
          min("timestamp") FILTER (WHERE ${this.pageviewWhere(query)}) AS first_view,
          count(*) FILTER (WHERE ${goalMatch(query.goal)}) AS hits
        FROM ${pageEvents}
        WHERE ${this.eventRange(query)}
        GROUP BY session_id, visitor_id
      ) AS matched
      LEFT JOIN ${sessions} ON sessions.id = matched.session_id
        AND sessions.website_id = ${query.websiteId}
        AND sessions.visitor_id = matched.visitor_id
      WHERE ${eligible}
    `;
  }

  async getGoalReport(query: GoalQuery): Promise<GoalResult> {
    const { trend } = query;
    const trendDimension = trend
      ? sql`, ('trend', least(${trend.count - 1}, floor((extract(epoch from first_view) * 1000
          - ${query.dateRange.from.getTime()}) / ${trend.intervalMs}))::text)`
      : sql``;
    // Reuse the full source totals before the display limit folds the tail into Other.
    const contributions = trend
      ? sql`UNION ALL
          SELECT 'contributions', value, sessions, converted, completions, position
          FROM ranked WHERE dimension = 'sources' AND completions > 0`
      : sql``;

    const rows = await this.db.execute<GoalRow>(sql`
      WITH visits AS (${this.goalVisits(query)}), ranked AS (
        SELECT dimension, value, count(*) AS sessions,
          count(*) FILTER (WHERE hits > 0) AS converted, sum(hits) AS completions,
          row_number() OVER (
            PARTITION BY dimension ORDER BY
              CASE WHEN dimension = 'trend' THEN value::bigint END,
              count(*) DESC, value COLLATE "C"
          ) AS position
        FROM visits
        CROSS JOIN LATERAL (VALUES
          ('summary', ''),
          ('sources', source),
          ('channels', channel),
          ('campaigns', campaign),
          ('entryPages', entry_page)
          ${trendDimension}
        ) AS breakdown(dimension, value)
        GROUP BY dimension, value
      )
      SELECT * FROM ranked WHERE position <= 10 OR dimension = 'trend'
      ${contributions}
      ORDER BY dimension, position
    `);
    return buildGoalResult(rows);
  }

  async getGoalSessions(
    query: GoalQuery,
    source?: string,
  ): Promise<GoalSession[]> {
    const rows = await this.db.execute<
      Omit<GoalSession, "completions"> & { completions: string }
    >(sql`
      SELECT visitor_id AS "visitorId", session_id AS "sessionId",
        first_view AS "firstView", source, entry_page AS "entryPage", hits AS completions
      FROM (${this.goalVisits(query)}) AS visits
      -- Retention can remove the timeline before its last goal events expire.
      WHERE hits > 0 AND available_session IS NOT NULL
        ${source === undefined ? sql`` : sql`AND source = ${source}`}
      ORDER BY first_view DESC, session_id, visitor_id
      LIMIT 20
    `);
    return rows.map((row) => ({
      ...row,
      firstView: new Date(row.firstView).toISOString(),
      completions: Number(row.completions),
    }));
  }

  async getGoalProperties(
    query: GoalQuery,
    allowed: string[],
  ): Promise<GoalProperty[]> {
    if (query.goal.type !== "event" || !allowed.length) return [];

    // Test membership rather than joining to each pageview, which would
    // multiply completions when a visit has several qualifying pageviews.
    const rows = await this.db.execute<GoalPropertyRow>(sql`
      WITH counts AS (
        SELECT name, raw #>> '{}' AS value, count(*) AS completions
        FROM ${pageEvents}
        CROSS JOIN LATERAL jsonb_each(
          CASE WHEN jsonb_typeof(custom_data) = 'object' THEN custom_data END
        ) AS property(name, raw)
        WHERE ${this.eventRange(query)} AND event_name = ${query.goal.value}
          AND (session_id, visitor_id) IN (
            SELECT session_id, visitor_id FROM ${pageEvents}
            WHERE ${this.pageviewWhere(query)}
          )
          AND name IN ${allowed}
          AND jsonb_typeof(raw) IN ('string', 'number', 'boolean')
        GROUP BY name, value
      ), ranked AS (
        SELECT *, sum(completions) OVER (PARTITION BY name) AS total,
          row_number() OVER (
            PARTITION BY name ORDER BY completions DESC, value COLLATE "C"
          ) AS position
        FROM counts
      )
      SELECT name, value, completions, total FROM ranked
      WHERE position <= 10 ORDER BY name COLLATE "C", position
    `);
    return buildGoalProperties(rows);
  }

  async getActiveVisitors(websiteId: string, minutes = 5): Promise<number> {
    const since = new Date(Date.now() - minutes * 60 * 1000);

    const result = await this.db
      .select({ count: countDistinct(pageEvents.visitorId) })
      .from(pageEvents)
      .where(
        and(
          eq(pageEvents.websiteId, websiteId),
          gte(pageEvents.timestamp, since),
        ),
      );

    return Number(result[0]?.count ?? 0);
  }

  async getTrackingStatus(
    websiteId: string,
    since: Date,
  ): Promise<TrackingStatus> {
    // Keep the counts bounded by the cutoff. Each latest signal can use
    // the site/timestamp index independently of the others.
    const [row] = await this.db.execute<{
      last_pageview_at: string | null;
      last_tracker_at: string | null;
      last_hostname: string | null;
      custom_events: string;
      excluded_properties: string;
    }>(sql`
      SELECT (
        SELECT max("timestamp") FROM ${pageEvents}
        WHERE website_id = ${websiteId} AND event_name = 'pageview'
      ) AS last_pageview_at, (
        SELECT max("timestamp") FROM ${pageEvents}
        WHERE website_id = ${websiteId} AND tracker
      ) AS last_tracker_at, (
        SELECT hostname FROM ${pageEvents}
        WHERE website_id = ${websiteId} AND hostname <> '' AND event_name <> 'identify'
        ORDER BY "timestamp" DESC, id DESC LIMIT 1
      ) AS last_hostname,
        count(*) FILTER (WHERE event_name NOT IN ('pageview', 'identify')) AS custom_events,
        coalesce(sum(excluded_properties), 0) AS excluded_properties
      FROM ${pageEvents}
      WHERE website_id = ${websiteId} AND ${gte(pageEvents.timestamp, since)}
    `);
    return {
      lastPageviewAt: row.last_pageview_at
        ? new Date(row.last_pageview_at)
        : null,
      lastTrackerAt: row.last_tracker_at ? new Date(row.last_tracker_at) : null,
      lastHostname: row.last_hostname,
      customEvents: Number(row.custom_events),
      excludedProperties: Number(row.excluded_properties),
    };
  }

  // ── User Journey Methods ──────────────────────────────────────────

  async linkVisitorIdentity(
    websiteId: string,
    visitorId: string,
    userId: string,
  ): Promise<void> {
    await this.db
      .insert(visitorIdentities)
      .values({ websiteId, visitorId, userId })
      .onConflictDoNothing();
  }

  // Check every link on this site before selecting an account. A shared
  // daily visitor ID must never connect two accounts or their histories.
  private identifiedVisitors(websiteId: string) {
    return sql`
      SELECT visitor_id, min(user_id) AS account_id
      FROM analytics.visitor_identities
      WHERE website_id = ${websiteId}
      GROUP BY visitor_id
      HAVING min(user_id) = max(user_id) AND trim(min(user_id)) <> ''
    `;
  }

  private async resolveIdentity(websiteId: string, visitorId: string) {
    const rows = await this.db.execute<{
      visitor_id: string;
      account_id: string;
    }>(sql`
      WITH identified AS (${this.identifiedVisitors(websiteId)})
      SELECT visitor_id, account_id FROM identified
      WHERE account_id IN (
        SELECT account_id FROM identified WHERE visitor_id = ${visitorId}
      )
    `);
    return {
      visitorIds: rows.length ? rows.map((row) => row.visitor_id) : [visitorId],
      userId: rows[0]?.account_id,
    };
  }

  // Filters qualify whole visits. With no filters, a funnel can also start
  // on a custom event in a visit that never recorded a pageview.
  private eligibleVisits(query: StatsQuery) {
    const where = query.filters?.length
      ? this.pageviewWhere(query)
      : this.eventRange(query);
    return sql`SELECT session_id, visitor_id FROM ${pageEvents} WHERE ${where}`;
  }

  private journeyWhere(
    websiteId: string,
    dateRange: DateRange,
    segment?: VisitorSegment,
  ) {
    // Include a visit that was already active when the report began.
    const visits = this.eligibleVisits({ ...segment, websiteId, dateRange });
    return and(
      eq(sessions.websiteId, websiteId),
      sql`(${sessions.id}, ${sessions.visitorId}) IN (${visits})`,
    );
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

    let funnelCondition: SQL | undefined;
    if (segment?.funnel) {
      const { steps, step, outcome } = segment.funnel;
      const levels = await this.funnelLevels({
        ...segment,
        websiteId,
        dateRange,
        steps,
      });
      const funnelVisitors: string[] = [];
      for (const [visitorId, level] of levels) {
        if (outcome === "reached" ? level >= step : level === step) {
          funnelVisitors.push(visitorId);
        }
      }
      // Bind the entire cohort once, even when it exceeds the parameter limit.
      funnelCondition = sql`${sessions.visitorId} = ANY(${sql.param(funnelVisitors)}::text[])`;
    }

    const where = and(
      this.journeyWhere(websiteId, dateRange, segment),
      search ? like(sessions.visitorId, `%${escapeLike(search)}%`) : undefined,
      funnelCondition,
    );

    // Count total distinct visitors
    const totalResult = await this.db
      .select({ total: countDistinct(sessions.visitorId) })
      .from(sessions)
      .where(where);
    const total = Number(totalResult[0]?.total ?? 0);

    // Get paginated visitor summaries from sessions
    const visitors = await this.db
      .select({
        visitorId: sessions.visitorId,
        firstSeen: sql<string>`MIN(${sessions.startedAt})`.as("first_seen"),
        lastSeen: sql<string>`MAX(${sessions.endedAt})`.as("last_seen"),
        totalSessions: count().as("total_sessions"),
        totalPageviews: sql<number>`COALESCE(SUM(${sessions.pageviews}), 0)`.as(
          "total_pageviews",
        ),
        totalEvents: sql<number>`COALESCE(SUM(${sessions.events}), 0)`.as(
          "total_events",
        ),
        avgDuration: sql<number>`COALESCE(AVG(${sessions.duration}), 0)`.as(
          "avg_duration",
        ),
        lastCountry:
          sql<string>`(ARRAY_AGG(${sessions.country} ORDER BY ${sessions.startedAt} DESC))[1]`.as(
            "last_country",
          ),
        lastCity:
          sql<string>`(ARRAY_AGG(${sessions.city} ORDER BY ${sessions.startedAt} DESC))[1]`.as(
            "last_city",
          ),
        devices: sql<string[]>`ARRAY_AGG(DISTINCT ${sessions.deviceType})`.as(
          "devices",
        ),
        browsers: sql<string[]>`ARRAY_AGG(DISTINCT ${sessions.browser})`.as(
          "browsers",
        ),
        operatingSystems: sql<string[]>`ARRAY_AGG(DISTINCT ${sessions.os})`.as(
          "operating_systems",
        ),
      })
      .from(sessions)
      .where(where)
      .groupBy(sessions.visitorId)
      .orderBy(desc(sql`MAX(${sessions.endedAt})`), sessions.visitorId)
      .limit(pageSize)
      .offset(offset);

    // Resolve userIds for display
    const visitorIds = visitors.map((v) => v.visitorId);
    const identityMap = new Map<string, string>();
    if (visitorIds.length > 0) {
      const identities = await this.db.execute<{
        visitor_id: string;
        account_id: string;
      }>(sql`
        SELECT * FROM (${this.identifiedVisitors(websiteId)}) AS identified
        WHERE visitor_id IN ${visitorIds}
      `);
      for (const row of identities) {
        identityMap.set(row.visitor_id, row.account_id);
      }
    }

    const data: VisitorSummary[] = visitors.map((row) => ({
      visitorId: row.visitorId,
      userId: identityMap.get(row.visitorId),
      firstSeen: String(row.firstSeen),
      lastSeen: String(row.lastSeen),
      totalSessions: Number(row.totalSessions),
      totalPageviews: Number(row.totalPageviews),
      totalEvents: Number(row.totalEvents),
      avgSessionDuration: Number(row.avgDuration),
      lastCountry: row.lastCountry || "",
      lastCity: row.lastCity || "",
      devices: (row.devices || []).filter(Boolean),
      browsers: (row.browsers || []).filter(Boolean),
      operatingSystems: (row.operatingSystems || []).filter(Boolean),
    }));

    return { data, total, page, pageSize };
  }

  async getVisitorSessions(
    websiteId: string,
    visitorId: string,
    dateRange: DateRange,
    limit = 50,
    segment?: VisitorSegment,
  ): Promise<VisitorSession[]> {
    // Funnels and specific visits stay scoped to the original daily visitor.
    const sessionId = segment?.sessionId;
    const visitorIds =
      segment?.funnel || sessionId !== undefined
        ? [visitorId]
        : (await this.resolveIdentity(websiteId, visitorId)).visitorIds;

    // Fetch sessions
    const sessionRows = await this.db
      .select()
      .from(sessions)
      .where(
        and(
          this.journeyWhere(websiteId, dateRange, segment),
          inArray(sessions.visitorId, visitorIds),
          sessionId === undefined ? undefined : eq(sessions.id, sessionId),
        ),
      )
      .orderBy(desc(sessions.startedAt))
      .limit(segment?.funnel ? 50 : limit);

    if (sessionRows.length === 0) return [];

    // Fetch all journey steps for these sessions in a single query
    const sessionIds = sessionRows.map((s) => s.id);
    const allEvents = await this.db
      .select({
        sessionId: pageEvents.sessionId,
        timestamp: pageEvents.timestamp,
        eventName: pageEvents.eventName,
        urlPath: pageEvents.urlPath,
        pageTitle: pageEvents.pageTitle,
        referrerPath: pageEvents.referrerPath,
        customData: pageEvents.customData,
      })
      .from(pageEvents)
      .where(
        and(
          eq(pageEvents.websiteId, websiteId),
          inArray(pageEvents.visitorId, visitorIds),
          inArray(pageEvents.sessionId, sessionIds),
        ),
      )
      .orderBy(asc(pageEvents.timestamp), pageEvents.id);

    // Group events by session
    const eventsBySession = new Map<string, typeof allEvents>();
    for (const ev of allEvents) {
      const list = eventsBySession.get(ev.sessionId) ?? [];
      list.push(ev);
      eventsBySession.set(ev.sessionId, list);
    }

    // Build result with journey steps
    const visits = sessionRows.map((sess) => {
      const events = eventsBySession.get(sess.id) ?? [];

      const steps: JourneyStep[] = events.map((ev, i) => {
        const nextTs = i < events.length - 1 ? events[i + 1].timestamp : null;
        const duration = nextTs
          ? Math.round((nextTs.getTime() - ev.timestamp.getTime()) / 1000)
          : 0;
        return {
          timestamp: ev.timestamp.toISOString(),
          eventName: ev.eventName,
          urlPath: ev.urlPath,
          pageTitle: ev.pageTitle,
          referrerPath: ev.referrerPath,
          duration,
          customData:
            (ev.customData as Record<string, string | number | boolean>) ??
            undefined,
        };
      });

      return {
        sessionId: sess.id,
        startedAt: sess.startedAt.toISOString(),
        endedAt: sess.endedAt.toISOString(),
        duration: sess.duration,
        entryPage: sess.entryPage,
        exitPage: sess.exitPage,
        pageviews: sess.pageviews,
        events: sess.events,
        isBounce: sess.isBounce,
        referrerDomain: sess.referrerDomain,
        utmSource: sess.utmSource,
        country: sess.country,
        city: sess.city,
        browser: sess.browser,
        os: sess.os,
        deviceType: sess.deviceType,
        screenSize: sess.screenSize,
        steps,
      };
    });
    return segment?.funnel
      ? selectFunnelVisit(visits, dateRange, segment.funnel)
      : visits;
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

    // Get aggregated visitor summary
    const summaryRows = await this.db
      .select({
        firstSeen: sql<string>`MIN(${sessions.startedAt})`.as("first_seen"),
        lastSeen: sql<string>`MAX(${sessions.endedAt})`.as("last_seen"),
        totalSessions: count().as("total_sessions"),
        totalPageviews: sql<number>`COALESCE(SUM(${sessions.pageviews}), 0)`.as(
          "total_pageviews",
        ),
        totalEvents: sql<number>`COALESCE(SUM(${sessions.events}), 0)`.as(
          "total_events",
        ),
        avgDuration: sql<number>`COALESCE(AVG(${sessions.duration}), 0)`.as(
          "avg_duration",
        ),
        lastCountry:
          sql<string>`(ARRAY_AGG(${sessions.country} ORDER BY ${sessions.startedAt} DESC))[1]`.as(
            "last_country",
          ),
        lastCity:
          sql<string>`(ARRAY_AGG(${sessions.city} ORDER BY ${sessions.startedAt} DESC))[1]`.as(
            "last_city",
          ),
        devices: sql<string[]>`ARRAY_AGG(DISTINCT ${sessions.deviceType})`.as(
          "devices",
        ),
        browsers: sql<string[]>`ARRAY_AGG(DISTINCT ${sessions.browser})`.as(
          "browsers",
        ),
        operatingSystems: sql<string[]>`ARRAY_AGG(DISTINCT ${sessions.os})`.as(
          "operating_systems",
        ),
      })
      .from(sessions)
      .where(
        and(
          eq(sessions.websiteId, websiteId),
          inArray(sessions.visitorId, visitorIds),
        ),
      );

    const row = summaryRows[0];
    if (!row || !row.firstSeen) return null;

    const visitor: VisitorSummary = {
      visitorId,
      userId,
      firstSeen: String(row.firstSeen),
      lastSeen: String(row.lastSeen),
      totalSessions: Number(row.totalSessions),
      totalPageviews: Number(row.totalPageviews),
      totalEvents: Number(row.totalEvents),
      avgSessionDuration: Number(row.avgDuration),
      lastCountry: row.lastCountry || "",
      lastCity: row.lastCity || "",
      devices: (row.devices || []).filter(Boolean),
      browsers: (row.browsers || []).filter(Boolean),
      operatingSystems: (row.operatingSystems || []).filter(Boolean),
    };

    // Get device breakdown
    const deviceRows = await this.db
      .select({
        deviceType: sessions.deviceType,
        browser: sessions.browser,
        os: sessions.os,
        screenSize: sessions.screenSize,
        sessionCount: count().as("session_count"),
        lastSeen: sql<string>`MAX(${sessions.endedAt})`.as("last_seen"),
      })
      .from(sessions)
      .where(
        and(
          eq(sessions.websiteId, websiteId),
          inArray(sessions.visitorId, visitorIds),
        ),
      )
      .groupBy(
        sessions.deviceType,
        sessions.browser,
        sessions.os,
        sessions.screenSize,
      )
      .orderBy(desc(count()));

    const devices: VisitorDevice[] = deviceRows.map((d) => ({
      deviceType: d.deviceType,
      browser: d.browser,
      os: d.os,
      screenSize: d.screenSize,
      sessions: Number(d.sessionCount),
      lastSeen: String(d.lastSeen),
    }));

    // Get activity heatmap (day-of-week × hour)
    const heatmapRows = await this.db
      .select({
        dayOfWeek: sql<number>`EXTRACT(DOW FROM ${pageEvents.timestamp})`.as(
          "day_of_week",
        ),
        hour: sql<number>`EXTRACT(HOUR FROM ${pageEvents.timestamp})`.as(
          "hour",
        ),
        eventCount: count().as("event_count"),
      })
      .from(pageEvents)
      .where(
        and(
          eq(pageEvents.websiteId, websiteId),
          inArray(pageEvents.visitorId, visitorIds),
          gte(pageEvents.timestamp, dateRange.from),
          lte(pageEvents.timestamp, dateRange.to),
        ),
      )
      .groupBy(
        sql`EXTRACT(DOW FROM ${pageEvents.timestamp})`,
        sql`EXTRACT(HOUR FROM ${pageEvents.timestamp})`,
      );

    const activityHeatmap: ActivityHeatmapPoint[] = heatmapRows.map((h) => ({
      dayOfWeek: Number(h.dayOfWeek),
      hour: Number(h.hour),
      count: Number(h.eventCount),
    }));

    // Get recent sessions with journey steps
    const recentSessions = await this.getVisitorSessions(
      websiteId,
      visitorId,
      dateRange,
      20,
      segment,
    );

    return { visitor, devices, recentSessions, activityHeatmap };
  }

  // ── Funnel Analysis ───────────────────────────────────────────────

  private async funnelLevels(query: FunnelQuery) {
    const events = await this.db
      .select({
        visitorId: pageEvents.visitorId,
        eventName: pageEvents.eventName,
        urlPath: pageEvents.urlPath,
      })
      .from(pageEvents)
      // History expiry can leave events after their session is gone. Count
      // only visits that can still be opened from User Journeys.
      .innerJoin(
        sessions,
        and(
          eq(sessions.id, pageEvents.sessionId),
          eq(sessions.websiteId, pageEvents.websiteId),
          eq(sessions.visitorId, pageEvents.visitorId),
        ),
      )
      .where(
        and(
          this.eventRange(query),
          query.filters?.length
            ? sql`(${pageEvents.sessionId}, ${pageEvents.visitorId}) IN (${this.eligibleVisits(query)})`
            : undefined,
        ),
      )
      .orderBy(asc(pageEvents.timestamp), pageEvents.id);

    const levels = new Map<string, number>();
    for (const event of events) {
      const level = levels.get(event.visitorId) ?? 0;
      const step = query.steps[level];
      if (step && matchesStep(step, event)) {
        levels.set(event.visitorId, level + 1);
      }
    }
    return levels;
  }

  async getFunnelResult(query: FunnelQuery): Promise<FunnelResult> {
    const { steps } = query;
    if (steps.length < 2) return buildFunnelResult([], []);

    const levels = await this.funnelLevels(query);
    const counts = new Array<number>(steps.length).fill(0);
    for (const level of levels.values()) {
      for (let i = 0; i < level; i++) counts[i]++;
    }
    return buildFunnelResult(steps, counts);
  }

  // ── Retention / Cohort Analysis ───────────────────────────────────

  async getRetention(query: RetentionQuery): Promise<RetentionResult> {
    const { websiteId, granularity } = query;
    const where = this.pageviewWhere(query);

    // Deduplicate across devices and daily IDs before counting accounts.
    const rows = await this.db.execute<RetentionRow>(sql`
      WITH activity AS (
        SELECT DISTINCT account_id,
          date_trunc(${granularity}, timestamp AT TIME ZONE 'UTC')::date AS activity_period
        FROM ${pageEvents}
        INNER JOIN (${this.identifiedVisitors(websiteId)}) AS identified USING (visitor_id)
        WHERE ${where}
      ), cohorts AS (
        SELECT activity_period,
          min(activity_period) OVER (PARTITION BY account_id) AS cohort_start
        FROM activity
      )
      SELECT cohort_start::text, activity_period::text, count(*) AS visitors
      FROM cohorts
      GROUP BY cohort_start, activity_period
      ORDER BY cohort_start, activity_period
    `);
    return buildRetention(query, rows);
  }

  private mapEventToRow(event: PageEvent) {
    return {
      websiteId: event.websiteId,
      sessionId: event.sessionId,
      visitorId: event.visitorId,
      timestamp: event.timestamp,
      eventName: event.eventName,
      urlPath: event.urlPath,
      urlQuery: event.urlQuery || "",
      referrerPath: event.referrerPath || "",
      referrerDomain: event.referrerDomain || "",
      utmSource: event.utmSource || "",
      utmMedium: event.utmMedium || "",
      utmCampaign: event.utmCampaign || "",
      utmContent: event.utmContent || "",
      utmTerm: event.utmTerm || "",
      country: event.country || "",
      region: event.region || "",
      city: event.city || "",
      browser: event.browser || "",
      browserVersion: event.browserVersion || "",
      os: event.os || "",
      osVersion: event.osVersion || "",
      deviceType: event.deviceType || "desktop",
      screenSize: event.screenSize || "",
      pageTitle: event.pageTitle || "",
      hostname: event.hostname || "",
      customData: event.customData || null,
      tracker: event.tracker ?? false,
      excludedProperties: event.excludedProperties ?? 0,
    };
  }
}
