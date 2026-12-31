import type {
  AnalyticsRepository,
  GoalQuery,
  StatsQuery,
} from "@tidemeter/analytics";
import { getPayload } from "payload";
import config from "@payload-config";
import { isDemoMode } from "./demo";
import { goalSchema } from "./goal";
import { goalBuckets, goalPoints, rankSources } from "./goal-trends";
import { privacyRules } from "./ingestion/privacy";
import { getPreviousPeriod } from "./utils/date";

export async function getGoalOptions(
  repo: AnalyticsRepository,
  query: StatsQuery,
) {
  const { events, pages } = await repo.getGoalOptions(query);
  return {
    events: events.filter(
      (value) => goalSchema.safeParse({ type: "event", value }).success,
    ),
    pages: pages.filter(
      (value) => goalSchema.safeParse({ type: "page", value }).success,
    ),
  };
}

// Both callers have authorized this website. Read only the hidden property
// setting on the server so a removed key stays hidden even in older reports.
async function allowedGoalProperties({ websiteId, goal }: GoalQuery) {
  if (goal.type !== "event") return [];
  if (isDemoMode()) return ["plan"];

  const payload = await getPayload({ config });
  const website = await payload.findByID({
    collection: "websites",
    id: websiteId,
    depth: 0,
    overrideAccess: true,
    showHiddenFields: true,
    select: { allowedEventProperties: true },
  });
  return privacyRules(website).properties;
}

export async function getGoalComparison(
  repo: AnalyticsRepository,
  query: GoalQuery,
) {
  const allowed = await allowedGoalProperties(query);
  const buckets = goalBuckets(query.dateRange);

  async function report(period: GoalQuery) {
    const [result, properties] = await Promise.all([
      repo.getGoalReport({ ...period, trend: buckets.trend }),
      allowed.length ? repo.getGoalProperties(period, allowed) : [],
    ]);
    const { trend, contributions, ...metrics } = result;
    return { report: { ...metrics, properties }, trend, contributions };
  }

  const [current, previous] = await Promise.all([
    report(query),
    report({ ...query, dateRange: getPreviousPeriod(query.dateRange) }),
  ]);
  // Keep the full set of attributed sources on the server. The browser only
  // needs the largest changes, totals, and aligned chart points.
  return {
    current: current.report,
    previous: previous.report,
    points: goalPoints(query.dateRange, current.trend, previous.trend),
    changes: rankSources(current, previous),
  };
}
