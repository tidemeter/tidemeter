import { NextRequest, NextResponse } from "next/server";
import { getAnalyticsRepository } from "@/lib/analytics";
import { requireWebsiteAccess } from "@/lib/auth";
import { goalSchema } from "@/lib/goal";
import { getGoalComparison, getGoalOptions } from "@/lib/goal-report";
import { parseDateRange, parseFilters } from "@/lib/utils/date";

type Context = { params: Promise<{ websiteId: string }> };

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
  const goal =
    type === null && value === null
      ? null
      : goalSchema.safeParse({ type, value });
  if (goal && !goal.success) {
    return NextResponse.json({ error: "Invalid goal." }, { status: 400 });
  }

  const { websiteId, domain } = auth;
  try {
    const repo = await getAnalyticsRepository();
    const result = goal
      ? await getGoalComparison(repo, {
          websiteId,
          domain,
          dateRange,
          goal: goal.data,
          filters: parseFilters(search),
        })
      : await getGoalOptions(repo, { websiteId, dateRange });
    return NextResponse.json(result, {
      headers: { "Cache-Control": "private, no-store" },
    });
  } catch {
    return NextResponse.json(
      { error: "Unable to load goals." },
      { status: 500 },
    );
  }
}
