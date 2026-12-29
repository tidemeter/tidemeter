import { notFound } from "next/navigation";
import {
  requireWebsitePageAccess,
  type WebsitePageAccess,
} from "@/lib/websites";
import { isDemoMode } from "@/lib/demo";
import { getAnalyticsRepository } from "@/lib/analytics";
import { goalSchema } from "@/lib/goal";
import { getGoalComparison, getGoalOptions } from "@/lib/goal-report";
import { GoalsDashboard } from "@/components/analytics/goals-dashboard";
import {
  getPreviousPeriod,
  inferInterval,
  parseFilters,
} from "@/lib/utils/date";
import { AnalyticsOverview } from "@/components/analytics/overview";
import type {
  AnalyticsRepository,
  BreakdownProperty,
  StatsQuery,
} from "@tidemeter/analytics";

interface Props {
  params: Promise<{ websiteId: string }>;
  searchParams: Promise<{
    from?: string;
    to?: string;
    filters?: string;
    view?: string;
    type?: string;
    value?: string;
  }>;
}

const BREAKDOWN_PROPERTIES: BreakdownProperty[] = [
  "url_path",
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

function getDateRange(sp: { from?: string; to?: string }) {
  const to = sp.to ? new Date(sp.to) : new Date();
  const from = sp.from
    ? new Date(sp.from)
    : new Date(to.getTime() - 30 * 24 * 60 * 60 * 1000);
  return { from, to };
}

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
  // Numeric id for analytics queries; public id for client-side links/APIs.
  const { website, numericId: websiteId, publicId } = access;

  const dateRange = getDateRange(sp);
  if (!(dateRange.from <= dateRange.to)) notFound();
  const filters = parseFilters(
    new URLSearchParams({ filters: sp.filters ?? "" }),
  );
  const repo = await getAnalyticsRepository();
  const query = { websiteId, domain: website.domain, dateRange, filters };
  const [activeVisitors, report] = await Promise.all([
    isDemoMode() ? null : repo.getActiveVisitors(websiteId),
    sp.view === "goals"
      ? getGoals(repo, query, access, sp)
      : getTraffic(repo, query),
  ]);

  return (
    <AnalyticsOverview
      websiteId={publicId}
      websiteName={website.name}
      dateRange={{
        from: dateRange.from.toISOString(),
        to: dateRange.to.toISOString(),
      }}
      activeVisitors={activeVisitors}
      filters={filters}
      report={report}
    />
  );
}

async function getGoals(
  repo: AnalyticsRepository,
  query: StatsQuery,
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
      ? getGoalComparison(repo, { ...query, domain: website.domain, goal })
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
      />
    ),
  };
}

async function getTraffic(repo: AnalyticsRepository, query: StatsQuery) {
  const interval = inferInterval(query.dateRange);
  const previousQuery = {
    ...query,
    dateRange: getPreviousPeriod(query.dateRange),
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
    timeSeries,
    previousTimeSeries,
    breakdowns: breakdownMap,
  };
}
