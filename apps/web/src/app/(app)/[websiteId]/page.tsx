import { notFound } from "next/navigation";
import {
  requireWebsitePageAccess,
  type WebsitePageAccess,
} from "@/lib/websites";
import { reportProps, type ReportParams, type ReportProps } from "@/lib/report";
import { isDemoMode } from "@/lib/demo";
import { getAnalyticsRepository } from "@/lib/analytics";
import { goalSchema } from "@/lib/goal";
import { getGoalComparison, getGoalOptions } from "@/lib/goal-report";
import { goalBuckets } from "@/lib/goal-trends";
import { GoalsDashboard } from "@/components/analytics/goals-dashboard";
import { getPreviousPeriod, inferInterval } from "@/lib/utils/date";
import { AnalyticsOverview } from "@/components/analytics/overview";
import { TrafficChart } from "@/components/analytics/traffic-chart";
import type {
  AnalyticsRepository,
  BreakdownProperty,
  StatsQuery,
} from "@tidemeter/analytics";

interface Props {
  params: Promise<{ websiteId: string }>;
  searchParams: Promise<
    ReportParams & {
      view?: string;
      type?: string;
      value?: string;
    }
  >;
}

const BREAKDOWN_PROPERTIES: BreakdownProperty[] = [
  "url_path",
  "hostname",
  "entry_page",
  "exit_page",
  "channel",
  "referrer_domain",
  "utm_source",
  "utm_medium",
  "utm_campaign",
  "utm_content",
  "utm_term",
  "country",
  "region",
  "city",
  "browser",
  "os",
  "device_type",
  "screen_size",
];

export default async function WebsiteAnalyticsPage({
  params,
  searchParams,
}: Props) {
  const { websiteId: websiteParam } = await params;
  const sp = await searchParams;

  // Authenticate and authorize: resolves the public tracking id (or legacy
  // numeric id) and verifies the user may access this website.
  const access = await requireWebsitePageAccess(websiteParam);
  if (!access) notFound();
  const props = reportProps(access, sp);
  const { dateRange, filters } = props;
  const repo = await getAnalyticsRepository();
  const query = {
    websiteId: access.numericId,
    domain: access.website.domain,
    dateRange,
    filters,
  };
  const [activeVisitors, report] = await Promise.all([
    isDemoMode() ? null : repo.getActiveVisitors(access.numericId),
    sp.view === "goals"
      ? getGoals(repo, query, access, sp)
      : getTraffic(repo, query, access),
  ]);

  return (
    <AnalyticsOverview
      {...props}
      activeVisitors={activeVisitors}
      report={report}
    />
  );
}

type ReportQuery = StatsQuery & Pick<ReportProps, "dateRange">;

async function getGoals(
  repo: AnalyticsRepository,
  query: ReportQuery,
  { website, publicId, canEdit }: WebsitePageAccess,
  { type, value }: { type?: string; value?: string },
) {
  const primaryGoal = website.primaryGoal ?? null;
  let goal = primaryGoal;
  if (type !== undefined || value !== undefined) {
    const preview = goalSchema.safeParse({ type, value });
    if (!preview.success) notFound();
    goal = preview.data;
  }

  const [options, comparison] = await Promise.all([
    getGoalOptions(repo, query),
    goal
      ? getGoalComparison(
          repo,
          { ...query, domain: website.domain, goal },
          goalBuckets(query.dateRange, query.dateRange.comparison),
        )
      : null,
  ]);

  return {
    view: "goals" as const,
    panel: (
      <GoalsDashboard
        key={publicId}
        websiteId={publicId}
        canEdit={canEdit}
        primaryGoal={primaryGoal}
        goal={goal}
        options={options}
        comparison={comparison}
        dateRange={query.dateRange}
        filters={query.filters ?? []}
        notes={website.chartNotes ?? []}
        websiteUpdatedAt={website.updatedAt}
      />
    ),
  };
}

async function getTraffic(
  repo: AnalyticsRepository,
  query: ReportQuery,
  { website, publicId, canEdit }: WebsitePageAccess,
) {
  const { comparison } = query.dateRange;
  const interval = inferInterval(query.dateRange, comparison);
  const previousQuery = {
    ...query,
    dateRange: comparison ?? getPreviousPeriod(query.dateRange),
  };
  const [stats, previousStats, timeSeries, previousTimeSeries, ...breakdowns] =
    await Promise.all([
      repo.getStats(query),
      repo.getStats(previousQuery),
      repo.getTimeSeries(query, interval),
      repo.getTimeSeries(previousQuery, interval),
      ...BREAKDOWN_PROPERTIES.map((property) =>
        repo.getBreakdown(query, property, 10),
      ),
    ]);

  const breakdownMap = Object.fromEntries(
    BREAKDOWN_PROPERTIES.map((prop, i) => [prop, breakdowns[i]]),
  ) as Record<BreakdownProperty, Awaited<ReturnType<typeof repo.getBreakdown>>>;

  return {
    view: "traffic" as const,
    stats,
    previousStats,
    chart: (
      <TrafficChart
        key={publicId}
        websiteId={publicId}
        websiteUpdatedAt={website.updatedAt}
        canEdit={canEdit}
        notes={website.chartNotes ?? []}
        dateRange={query.dateRange}
        series={timeSeries}
        comparison={comparison}
        previous={previousTimeSeries.data}
      />
    ),
    breakdowns: breakdownMap,
  };
}
