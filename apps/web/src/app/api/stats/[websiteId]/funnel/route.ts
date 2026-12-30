import { NextRequest, NextResponse } from "next/server";
import { getAnalyticsRepository } from "@/lib/analytics";
import { requireWebsiteAccess } from "@/lib/auth";
import { parseDateRange, parseFilters } from "@/lib/utils/date";
import { siteFunnels } from "@/lib/funnel-report";
import { isWebsiteRowId } from "@/lib/validation";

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
  const funnelId = searchParams.get("funnelId");

  if (!funnelId || !isWebsiteRowId(funnelId)) {
    return NextResponse.json(
      { error: "A valid funnelId is required" },
      { status: 400 },
    );
  }

  const dateRange = parseDateRange(searchParams);
  if (!(dateRange.from <= dateRange.to)) {
    return NextResponse.json({ error: "Invalid date range" }, { status: 400 });
  }
  const filters = parseFilters(searchParams);

  try {
    const [funnel] = await siteFunnels(websiteId, funnelId);
    if (!funnel) {
      return NextResponse.json({ error: "Funnel not found" }, { status: 404 });
    }

    const repo = await getAnalyticsRepository();
    const result = await repo.getFunnelResult({
      websiteId,
      dateRange,
      domain: auth.domain,
      steps: funnel.steps,
      filters,
    });

    return NextResponse.json(result, {
      headers: { "Cache-Control": "private, max-age=60" },
    });
  } catch (error) {
    console.error("[stats/funnel] Error:", error);
    return NextResponse.json(
      { error: "Failed to fetch funnel data" },
      { status: 500 },
    );
  }
}
