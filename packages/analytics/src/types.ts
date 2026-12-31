/**
 * Core types for the TideMeter analytics data layer.
 */

export interface PageEvent {
  id?: string;
  websiteId: string;
  sessionId: string;
  visitorId: string;
  timestamp: Date;
  eventName: string; // 'pageview' or custom event name
  urlPath: string;
  urlQuery: string;
  referrerPath: string;
  referrerDomain: string;
  utmSource: string;
  utmMedium: string;
  utmCampaign: string;
  utmContent: string;
  utmTerm: string;
  country: string;
  region: string;
  city: string;
  browser: string;
  browserVersion: string;
  os: string;
  osVersion: string;
  deviceType: string; // 'desktop' | 'mobile' | 'tablet'
  screenSize: string;
  pageTitle: string;
  hostname: string;
  customData?: Record<string, string | number | boolean>;
  tracker?: boolean;
  /** Count of discarded properties. No excluded keys or values are stored. */
  excludedProperties?: number;
}

export interface Session {
  id: string;
  websiteId: string;
  visitorId: string;
  startedAt: Date;
  endedAt: Date;
  duration: number;
  entryPage: string;
  exitPage: string;
  pageviews: number;
  events: number;
  isBounce: boolean;
  referrerDomain: string;
  referrerPath: string;
  utmSource: string;
  utmMedium: string;
  utmCampaign: string;
  country: string;
  region: string;
  city: string;
  browser: string;
  os: string;
  deviceType: string;
  screenSize: string;
}

export interface DateRange {
  from: Date;
  to: Date;
}

export interface StatsFilter {
  property: string;
  operator: "eq" | "neq" | "contains";
  value: string;
}

export interface StatsQuery {
  websiteId: string;
  /** Exclude the site's own referrals when classifying acquisition channels. */
  domain?: string;
  dateRange: DateRange;
  filters?: StatsFilter[];
}

export interface StatsResult {
  visitors: number;
  pageviews: number;
  sessions: number;
  bounceRate: number;
  avgDuration: number;
  viewsPerVisit: number;
}

export interface TrackingStatus {
  lastPageviewAt: Date | null;
  lastTrackerAt: Date | null;
  lastHostname: string | null;
  customEvents: number;
  excludedProperties: number;
}

export interface TimeSeriesPoint {
  date: string;
  visitors: number;
  pageviews: number;
  sessions: number;
}

export type TimeInterval = "hour" | "day" | "week" | "month";

export interface TimeSeriesResult {
  data: TimeSeriesPoint[];
  interval: TimeInterval;
}

export interface BreakdownItem {
  value: string;
  visitors: number;
  pageviews: number;
  percentage: number;
}

export type BreakdownProperty =
  | "url_path"
  | "channel"
  | "referrer_domain"
  | "country"
  | "region"
  | "city"
  | "browser"
  | "browser_version"
  | "os"
  | "os_version"
  | "device_type"
  | "screen_size"
  | "utm_source"
  | "utm_medium"
  | "utm_campaign"
  | "utm_content"
  | "utm_term"
  | "entry_page"
  | "exit_page"
  | "hostname"
  | "page_title";

export interface BreakdownResult {
  property: BreakdownProperty;
  data: BreakdownItem[];
  total: number;
}

// ── Goal Types ──────────────────────────────────────────────────────

export interface GoalDefinition {
  type: "event" | "page";
  value: string;
}

export interface GoalQuery extends StatsQuery {
  goal: GoalDefinition;
  domain: string;
  /** Group visits by elapsed time. The last interval includes the report end. */
  trend?: { intervalMs: number; count: number };
  /** Restrict visits by first matching view without cutting off later goals. */
  firstViewRange?: DateRange;
}

export interface GoalOptions {
  events: string[];
  pages: string[];
}

export interface GoalMetrics {
  sessions: number;
  convertedSessions: number;
  completions: number;
  /** Percentage of eligible sessions that converted, or null without sessions. */
  conversionRate: number | null;
}

export interface GoalBreakdownRow extends GoalMetrics {
  value: string;
  other?: boolean;
}

export interface GoalResult {
  summary: GoalMetrics;
  sources: GoalBreakdownRow[];
  channels: GoalBreakdownRow[];
  campaigns: GoalBreakdownRow[];
  entryPages: GoalBreakdownRow[];
  /** Sparse buckets and uncapped source totals used only to compare periods. */
  trend?: (GoalMetrics & { index: number })[];
  contributions?: { source: string; completions: number }[];
}

export interface GoalSession {
  visitorId: string;
  sessionId: string;
  firstView: string;
  source: string;
  entryPage: string;
  completions: number;
}

export interface GoalProperty {
  name: string;
  /** All completions with this property, including values outside the top ten. */
  total: number;
  values: { value: string; completions: number }[];
}

// ── Funnel Types ────────────────────────────────────────────────────

/** A single step definition in a funnel */
export interface FunnelStepDefinition {
  name: string;
  matchType: "url_path" | "event_name";
  matchOperator: "equals" | "contains" | "starts_with";
  matchValue: string;
}

/** Query input for funnel analysis */
export interface FunnelQuery extends StatsQuery {
  steps: FunnelStepDefinition[];
}

/** Result for a single step in a funnel */
export interface FunnelStepResult {
  name: string;
  visitors: number;
  conversionRate: number; // percentage relative to step 1
  dropoffRate: number; // percentage that dropped off from previous step
}

/** Full funnel analysis result */
export interface FunnelResult {
  totalVisitors: number; // distinct visitors who reached step 1
  convertedVisitors: number;
  overallConversionRate: number;
  steps: FunnelStepResult[];
}

// ── Retention / Cohort Types ────────────────────────────────────────

export type CohortGranularity = "day" | "week" | "month";

/** Query input for cohort retention analysis */
export interface RetentionQuery extends StatsQuery {
  granularity: CohortGranularity;
}

/** A single cell in the retention grid */
export interface RetentionCell {
  period: number; // 0 = cohort period itself, 1 = first return period, etc.
  visitors: number;
  percentage: number; // % of cohort that returned
}

/** Accounts grouped by their first matching, unambiguously linked pageview in the range. */
export interface RetentionCohort {
  date: string; // cohort start date (ISO string)
  visitors: number; // distinct accounts in this cohort
  /** Missing cells up to this offset have zero returns. Later periods have not started. */
  lastPeriod: number;
  retention: RetentionCell[];
}

/** Full retention/cohort analysis result */
export interface RetentionResult {
  granularity: CohortGranularity;
  cohorts: RetentionCohort[];
}

// ── User Journey Types ──────────────────────────────────────────────

export interface VisitorSegment {
  domain?: string;
  filters?: StatsFilter[];
  /** Show a specific visit in the journey timeline, leaving profile totals intact. */
  sessionId?: string;
  funnel?: {
    steps: FunnelStepDefinition[];
    /** One-based. Dropped visitors reached this step but not the next one. */
    step: number;
    outcome: "reached" | "dropped";
  };
}

/** Aggregated visitor profile for the visitor list */
export interface VisitorSummary {
  visitorId: string;
  userId?: string;
  firstSeen: string;
  lastSeen: string;
  totalSessions: number;
  totalPageviews: number;
  totalEvents: number;
  avgSessionDuration: number;
  lastCountry: string;
  lastCity: string;
  devices: string[];
  browsers: string[];
  operatingSystems: string[];
}

/** Paginated result for visitor list */
export interface VisitorListResult {
  data: VisitorSummary[];
  total: number;
  page: number;
  pageSize: number;
}

/** A single session belonging to a visitor, with its journey steps */
export interface VisitorSession {
  sessionId: string;
  startedAt: string;
  endedAt: string;
  duration: number;
  entryPage: string;
  exitPage: string;
  pageviews: number;
  events: number;
  isBounce: boolean;
  referrerDomain: string;
  utmSource: string;
  country: string;
  city: string;
  browser: string;
  os: string;
  deviceType: string;
  screenSize: string;
  steps: JourneyStep[];
}

/** A single step in a user journey (one page event within a session) */
export interface JourneyStep {
  timestamp: string;
  eventName: string;
  urlPath: string;
  pageTitle: string;
  referrerPath: string;
  duration: number; // seconds spent on this step (0 for last)
  customData?: Record<string, string | number | boolean>;
}

/** Activity counts grouped by day-of-week (0-6) and hour (0-23) for heatmap */
export interface ActivityHeatmapPoint {
  dayOfWeek: number;
  hour: number;
  count: number;
}

/** Devices used by a single visitor */
export interface VisitorDevice {
  deviceType: string;
  browser: string;
  os: string;
  screenSize: string;
  sessions: number;
  lastSeen: string;
}

export interface VisitorProfileResult {
  visitor: VisitorSummary;
  devices: VisitorDevice[];
  recentSessions: VisitorSession[];
  activityHeatmap: ActivityHeatmapPoint[];
}

export interface AnalyticsRepository {
  // Write operations
  insertEvent(event: PageEvent): Promise<void>;
  insertEvents(events: PageEvent[]): Promise<void>;
  upsertSession(session: Session): Promise<void>;
  /** Exclusive UTC date boundary. Only scheduled expiry passes null for all sites. */
  deleteAnalyticsBefore(websiteId: string | null, before: Date): Promise<void>;

  // Read operations
  getStats(query: StatsQuery): Promise<StatsResult>;
  getTimeSeries(
    query: StatsQuery,
    interval: TimeInterval,
  ): Promise<TimeSeriesResult>;
  getBreakdown(
    query: StatsQuery,
    property: BreakdownProperty,
    limit?: number,
  ): Promise<BreakdownResult>;
  getActiveVisitors(websiteId: string, minutes?: number): Promise<number>;
  /** Latest signals across retained history and counts since the inclusive cutoff. */
  getTrackingStatus(websiteId: string, since: Date): Promise<TrackingStatus>;
  getGoalOptions(query: StatsQuery): Promise<GoalOptions>;
  /** Counts in goal order, even when the visit's pageview predates the alert window. */
  countGoalCompletions(
    websiteId: string,
    dateRange: DateRange,
    goals: GoalDefinition[],
  ): Promise<number[]>;
  getGoalReport(query: GoalQuery): Promise<GoalResult>;
  getGoalSessions(query: GoalQuery, source?: string): Promise<GoalSession[]>;
  getGoalProperties(query: GoalQuery, allowed: string[]): Promise<GoalProperty[]>;

  // User journey operations
  linkVisitorIdentity(
    websiteId: string,
    visitorId: string,
    userId: string,
  ): Promise<void>;
  getVisitors(
    websiteId: string,
    dateRange: DateRange,
    page: number,
    pageSize: number,
    search?: string,
    segment?: VisitorSegment,
  ): Promise<VisitorListResult>;
  getVisitorProfile(
    websiteId: string,
    visitorId: string,
    dateRange: DateRange,
    segment?: VisitorSegment,
  ): Promise<VisitorProfileResult | null>;
  getVisitorSessions(
    websiteId: string,
    visitorId: string,
    dateRange: DateRange,
    limit?: number,
    segment?: VisitorSegment,
  ): Promise<VisitorSession[]>;

  // Funnel analysis
  getFunnelResult(query: FunnelQuery): Promise<FunnelResult>;

  // Retention / Cohort analysis
  getRetention(query: RetentionQuery): Promise<RetentionResult>;

  // Lifecycle
  initialize(): Promise<void>;
  close(): Promise<void>;
}
