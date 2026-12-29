import type {
  AnalyticsRepository,
  GoalQuery,
  StatsQuery,
} from "@tidemeter/analytics";
import { goalSchema } from "./goal";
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

export async function getGoalComparison(
  repo: AnalyticsRepository,
  query: GoalQuery,
) {
  const [current, previous] = await Promise.all([
    repo.getGoalReport(query),
    repo.getGoalReport({
      ...query,
      dateRange: getPreviousPeriod(query.dateRange),
    }),
  ]);
  return { current, previous };
}
