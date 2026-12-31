import { NextRequest, NextResponse } from "next/server";
import { getAnalyticsRepository } from "@/lib/analytics";
import { requireWebsiteAccess } from "@/lib/auth";
import { goalSchema } from "@/lib/goal";
import { getGoalComparison, getGoalOptions } from "@/lib/goal-report";
import { goalBuckets, rankSources } from "@/lib/goal-trends";
import {
  getPreviousPeriod,
  parseDateRange,
  parseFilters,
} from "@/lib/utils/date";
import { databaseText } from "@/lib/validation";

type Context = { params: Promise<{ websiteId: string }> };
const headers = { "Cache-Control": "private, no-store" };

export async function GET(request: NextRequest, { params }: Context) {
  const auth = await requireWebsiteAccess((await params).websiteId);
  if ("error" in auth) return auth.error;

  const search = request.nextUrl.searchParams;
  const from = search.get("from");
  const to = search.get("to");
  const incompleteRange = (from !== null || to !== null) && (!from || !to);
  const dateRange = parseDateRange(search);
  if (incompleteRange || !(dateRange.from <= dateRange.to)) {
    return NextResponse.json({ error: "Invalid date range." }, { status: 400 });
  }

  const type = search.get("type");
  const value = search.get("value");
  const point = search.get("point");
  const sessions = search.get("sessions");
  const source = search.get("source");
  const goal =
    type === null && value === null
      ? null
      : goalSchema.safeParse({ type, value });
  if (goal && !goal.success) {
    return NextResponse.json({ error: "Invalid goal." }, { status: 400 });
  }

  const { trend, bounds } = goalBuckets(dateRange);
  if (
    ((point !== null || sessions !== null) && !goal) ||
    (point !== null &&
      (!/^\d+$/.test(point) || Number(point) >= trend.count)) ||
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
    const previous = getPreviousPeriod(dateRange);
    // Keep the full period for eligibility and completions, even on a point.
    function selected(period: typeof dateRange) {
      return {
        ...query,
        dateRange: period,
        firstViewRange:
          point === null ? undefined : bounds(period, Number(point)),
      };
    }

    if (sessions) {
      const visits = await repo.getGoalSessions(
        selected(sessions === "current" ? dateRange : previous),
        source ?? undefined,
      );
      return NextResponse.json({ sessions: visits }, { headers });
    }
    if (point !== null) {
      const [now, before] = await Promise.all([
        repo.getGoalReport({ ...selected(dateRange), trend }),
        repo.getGoalReport({ ...selected(previous), trend }),
      ]);
      return NextResponse.json(rankSources(now, before), { headers });
    }
    return NextResponse.json(await getGoalComparison(repo, query), { headers });
  } catch {
    return NextResponse.json(
      { error: "Unable to load goals." },
      { status: 500 },
    );
  }
}
