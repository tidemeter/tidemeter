import { NextRequest, NextResponse } from "next/server";
import { getAnalyticsRepository } from "@/lib/analytics";
import { visitorQuery } from "../../query";

interface RouteParams {
  params: Promise<{ websiteId: string; visitorId: string }>;
}

export async function GET(request: NextRequest, { params }: RouteParams) {
  const { websiteId: websiteParam, visitorId } = await params;

  try {
    const query = await visitorQuery(
      websiteParam,
      request.nextUrl.searchParams,
    );
    if ("error" in query) return query.error;
    const { websiteId, dateRange, segment } = query;
    const limit = Math.min(
      100,
      Math.max(1, parseInt(query.params.limit, 10) || 50),
    );
    const repo = await getAnalyticsRepository();
    const sessions = await repo.getVisitorSessions(
      websiteId,
      visitorId,
      dateRange,
      limit,
      segment,
    );

    return NextResponse.json(
      { sessions },
      {
        headers: { "Cache-Control": "private, max-age=30" },
      },
    );
  } catch (error) {
    console.error("[stats/visitors/sessions] Error:", error);
    return NextResponse.json(
      { error: "Failed to fetch visitor sessions" },
      { status: 500 },
    );
  }
}
