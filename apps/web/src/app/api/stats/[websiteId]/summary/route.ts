import { NextRequest, NextResponse } from "next/server";
import { getAnalyticsRepository } from "@/lib/analytics";
import { requireWebsiteAccess } from "@/lib/auth";
import { parseDateRange, parseFilters } from "@/lib/utils/date";

interface RouteParams {
  params: Promise<{ websiteId: string }>;
}

export async function GET(request: NextRequest, { params }: RouteParams) {
  const { websiteId: websiteParam } = await params;

  const auth = await requireWebsiteAccess(websiteParam);
  if ("error" in auth) return auth.error;
  // Resolve to the canonical numeric id that analytics data is keyed by.
  const websiteId = auth.websiteId;

  const searchParams = request.nextUrl.searchParams;
  const dateRange = parseDateRange(searchParams);
  const filters = parseFilters(searchParams);

  try {
    const repo = await getAnalyticsRepository();
    const stats = await repo.getStats({
      websiteId,
      domain: auth.domain,
      dateRange,
      filters,
    });

    return NextResponse.json(stats, {
      headers: { "Cache-Control": "private, max-age=60" },
    });
  } catch (error) {
    console.error("[stats/summary] Error:", error);
    return NextResponse.json(
      { error: "Failed to fetch stats" },
      { status: 500 },
    );
  }
}
