import { NextRequest, NextResponse } from "next/server";
import { getAnalyticsRepository } from "@/lib/analytics";
import { requireWebsiteAccess } from "@/lib/auth";
import { goalSchema } from "@/lib/goal";
import { getGoalComparison, getGoalOptions } from "@/lib/goal-report";
import { goalBuckets, rankSources } from "@/lib/goal-trends";
import { parseReportRange } from "@/lib/report";
import { parseDateRange, parseFilters } from "@/lib/utils/date";
import { databaseText } from "@/lib/validation";

type Context = { params: Promise<{ websiteId: string }> };
const headers = { "Cache-Control": "private, no-store" };

export async function GET(request: NextRequest, { params }: Context) {
  const auth = await requireWebsiteAccess((await params).websiteId);
  if ("error" in auth) return auth.error;

  const search = request.nextUrl.searchParams;
  const custom = parseReportRange(search.get("from"), search.get("to"));
  const comparison = parseReportRange(
    search.get("compareFrom"),
    search.get("compareTo"),
  );
  if (custom === null || comparison === null) {
    return NextResponse.json({ error: "Invalid date range." }, { status: 400 });
  }
  const dateRange = custom ?? parseDateRange(search);

  const type = search.get("type");
  const value = search.get("value");
  const pointParam = search.get("point");
  const point = pointParam === null ? null : Number(pointParam);
  const sessions = search.get("sessions");
  const source = search.get("source");
  const goal =
    type === null && value === null
      ? null
      : goalSchema.safeParse({ type, value });
  if (goal && !goal.success) {
    return NextResponse.json({ error: "Invalid goal." }, { status: 400 });
  }

  const buckets = goalBuckets(dateRange, comparison);
  if (
    ((point !== null || sessions !== null) && !goal) ||
    (point !== null &&
      (!/^\d+$/.test(pointParam ?? "") ||
        point >= buckets.current.trend.count)) ||
    (sessions !== null && sessions !== "current" && sessions !== "previous") ||
    (source !== null &&
      (!sessions || !databaseText.min(1).max(512).safeParse(source).success))
  ) {
    return NextResponse.json(
      { error: "Invalid goal selection." },
      { status: 400 },
    );
  }

  const { websiteId, domain } = auth;
  try {
    const repo = await getAnalyticsRepository();
    if (!goal) {
      const options = await getGoalOptions(repo, { websiteId, dateRange });
      return NextResponse.json(options, { headers });
    }

    const query = {
      websiteId,
      domain,
      dateRange,
      goal: goal.data,
      filters: parseFilters(search),
    };
    // Keep the full period for eligibility and completions, even on a point.
    function selected(period: typeof buckets.current) {
      return {
        ...query,
        dateRange: period.dateRange,
        firstViewRange: point === null ? undefined : period.bounds(point),
      };
    }

    const paired = point === null || point < buckets.previous.trend.count;
    if (sessions) {
      if (sessions === "previous" && !paired) {
        return NextResponse.json({ sessions: [] }, { headers });
      }
      const visits = await repo.getGoalSessions(
        selected(buckets[sessions]),
        source ?? undefined,
      );
      return NextResponse.json({ sessions: visits }, { headers });
    }
    if (point !== null) {
      const [now, before] = await Promise.all([
        repo.getGoalReport({
          ...selected(buckets.current),
          trend: buckets.current.trend,
        }),
        paired
          ? repo.getGoalReport({
              ...selected(buckets.previous),
              trend: buckets.previous.trend,
            })
          : null,
      ]);
      return NextResponse.json(rankSources(now, before), { headers });
    }
    return NextResponse.json(await getGoalComparison(repo, query, buckets), {
      headers,
    });
  } catch {
    return NextResponse.json(
      { error: "Unable to load goals." },
      { status: 500 },
    );
  }
}
