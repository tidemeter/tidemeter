import { NextRequest, NextResponse } from "next/server";
import { Forbidden, getPayload } from "payload";
import { z } from "zod";
import config from "@payload-config";
import { requireWebsiteAccess } from "@/lib/auth";
import { databaseText } from "@/lib/validation";

const settings = z
  .object({
    name: databaseText.trim().min(1, "Website name is required."),
    domain: databaseText.trim().toLowerCase().min(1, "Domain is required."),
    shareId: databaseText.nullable(),
  })
  .partial();

type Ctx = { params: Promise<{ publicId: string }> };

/**
 * Dashboard-facing website endpoint keyed by the public id so the numeric row
 * id never reaches the browser. Authorization is enforced by
 * `requireWebsiteAccess`; the resolved numeric id is used internally only.
 */
export async function GET(_req: NextRequest, { params }: Ctx) {
  const { publicId } = await params;
  const auth = await requireWebsiteAccess(publicId);
  if ("error" in auth) return auth.error;
  const payload = await getPayload({ config });
  const w = await payload.findByID({
    collection: "websites",
    id: auth.websiteId,
    overrideAccess: true,
    depth: 0,
  });
  return NextResponse.json(
    {
      name: w.name,
      domain: w.domain,
      shareId: auth.canEdit ? (w.shareId ?? null) : null,
      canDeleteHistory: auth.isOwner,
    },
    { headers: { "Cache-Control": "private, no-store" } },
  );
}

export async function PATCH(req: NextRequest, { params }: Ctx) {
  const { publicId } = await params;
  const auth = await requireWebsiteAccess(publicId, "write");
  if ("error" in auth) return auth.error;
  const body = await req.json().catch(() => null);
  const parsed = settings.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues[0].message },
      { status: 400 },
    );
  }
  const payload = await getPayload({ config });
  try {
    const w = await payload.update({
      collection: "websites",
      id: auth.websiteId,
      data: parsed.data,
      user: auth.user,
      overrideAccess: false,
    });
    return NextResponse.json({
      name: w.name,
      domain: w.domain,
      shareId: w.shareId ?? null,
    });
  } catch (error) {
    if (error instanceof Forbidden) {
      return NextResponse.json({ error: "Forbidden" }, { status: 403 });
    }
    // Database errors can include the entire row, including IPs and share links.
    console.error("[websites] Failed to update website settings");
    return NextResponse.json(
      { error: "Could not save website settings." },
      { status: 500 },
    );
  }
}

export async function DELETE(_req: NextRequest, { params }: Ctx) {
  const { publicId } = await params;
  const auth = await requireWebsiteAccess(publicId, "owner");
  if ("error" in auth) return auth.error;
  const payload = await getPayload({ config });
  try {
    await payload.delete({
      collection: "websites",
      id: auth.websiteId,
      user: auth.user,
      overrideAccess: false,
    });
  } catch (error) {
    if (error instanceof Forbidden) {
      return NextResponse.json({ error: "Forbidden" }, { status: 403 });
    }
    throw error;
  }
  return NextResponse.json({ ok: true });
}
