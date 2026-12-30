import { NextRequest, NextResponse } from "next/server";
import { getAnalyticsRepository } from "@/lib/analytics";
import { visitorQuery } from "./query";
import { visitorPagination } from "@/lib/funnel-report";

interface RouteParams {
  params: Promise<{ websiteId: string }>;
}

export async function GET(request: NextRequest, { params }: RouteParams) {
  const { websiteId: websiteParam } = await params;

  try {
    const query = await visitorQuery(
      websiteParam,
      request.nextUrl.searchParams,
    );
    if ("error" in query) return query.error;
    const { websiteId, dateRange, segment } = query;
    const { page, pageSize, search } = visitorPagination(query.params);
    const repo = await getAnalyticsRepository();
    const result = await repo.getVisitors(
      websiteId,
      dateRange,
      page,
      pageSize,
      search,
      segment,
    );

    return NextResponse.json(result, {
      headers: { "Cache-Control": "private, max-age=30" },
    });
  } catch (error) {
    console.error("[stats/visitors] Error:", error);
    return NextResponse.json(
      { error: "Failed to fetch visitors" },
      { status: 500 },
    );
  }
}
