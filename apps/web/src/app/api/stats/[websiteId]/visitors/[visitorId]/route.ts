import { NextRequest, NextResponse } from "next/server";
import { getAnalyticsRepository } from "@/lib/analytics";
import { visitorQuery } from "../query";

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
    const repo = await getAnalyticsRepository();
    const profile = await repo.getVisitorProfile(
      websiteId,
      visitorId,
      dateRange,
      segment,
    );

    if (!profile) {
      return NextResponse.json({ error: "Visitor not found" }, { status: 404 });
    }

    return NextResponse.json(profile, {
      headers: { "Cache-Control": "private, max-age=30" },
    });
  } catch (error) {
    console.error("[stats/visitors/profile] Error:", error);
    return NextResponse.json(
      { error: "Failed to fetch visitor profile" },
      { status: 500 },
    );
  }
}
