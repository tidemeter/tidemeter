import { NextResponse } from "next/server";
import { z } from "zod";
import { requireWebsiteAccess } from "@/lib/auth";
import { deleteAnalyticsBefore } from "@/lib/analytics-expiry";

const deletion = z.object({
  before: z.iso.date(),
  confirm: z.literal(true),
});

export async function DELETE(
  request: Request,
  { params }: { params: Promise<{ publicId: string }> },
) {
  const { publicId } = await params;
  const auth = await requireWebsiteAccess(publicId, "owner");
  if ("error" in auth) return auth.error;

  if (
    request.headers.get("content-type")?.split(";")[0] !== "application/json" ||
    request.headers.get("sec-fetch-site") === "cross-site"
  ) {
    return NextResponse.json({ error: "Invalid request" }, { status: 403 });
  }
  const input = deletion.safeParse(await request.json().catch(() => null));
  if (
    !input.success ||
    input.data.before < "1970-01-01" ||
    input.data.before > new Date().toISOString().slice(0, 10)
  ) {
    return NextResponse.json(
      { error: "Confirm a valid UTC cutoff through today." },
      { status: 400 },
    );
  }

  try {
    await deleteAnalyticsBefore(auth.websiteId, new Date(input.data.before));
    return new NextResponse(null, { status: 204 });
  } catch {
    return NextResponse.json(
      {
        error: "History cleanup failed. Check database permissions and retry.",
      },
      { status: 500 },
    );
  }
}
