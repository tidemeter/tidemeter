import { NextResponse } from "next/server";
import { requireWebsiteAccess } from "@/lib/auth";
import { visitorSegment } from "@/lib/funnel-report";
import { parseDateRange, parseFilters } from "@/lib/utils/date";

export async function visitorQuery(site: string, search: URLSearchParams) {
  const auth = await requireWebsiteAccess(site);
  if ("error" in auth) return auth;

  const dateRange = parseDateRange(search);
  if (!(dateRange.from <= dateRange.to)) {
    return {
      error: NextResponse.json(
        { error: "Invalid date range" },
        { status: 400 },
      ),
    };
  }
  const params = Object.fromEntries(search);
  const segment = await visitorSegment(
    auth.websiteId,
    auth.domain,
    parseFilters(search),
    params,
  );
  if (!segment) {
    return {
      error: NextResponse.json(
        { error: "Invalid funnel selection" },
        { status: 400 },
      ),
    };
  }
  return { websiteId: auth.websiteId, dateRange, segment, params };
}
