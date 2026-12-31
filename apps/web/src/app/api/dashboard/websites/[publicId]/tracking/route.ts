import { NextResponse } from "next/server";
import { requireWebsiteAccess } from "@/lib/auth";
import { getAnalyticsRepository } from "@/lib/analytics";

type Context = { params: Promise<{ publicId: string }> };

export async function GET(_request: Request, { params }: Context) {
  const auth = await requireWebsiteAccess((await params).publicId);
  if ("error" in auth) return auth.error;
  const headers = { "Cache-Control": "private, no-store" };
  try {
    const repo = await getAnalyticsRepository();
    const since = new Date(Date.now() - 24 * 60 * 60_000);
    const status = await repo.getTrackingStatus(auth.websiteId, since);
    return NextResponse.json(
      {
        ...status,
        domain: auth.domain.trim().toLowerCase(),
        enabled: auth.isActive,
        canTest: auth.isOwner,
      },
      { headers },
    );
  } catch {
    return NextResponse.json(
      { error: "Could not read tracking status." },
      { status: 503, headers },
    );
  }
}
