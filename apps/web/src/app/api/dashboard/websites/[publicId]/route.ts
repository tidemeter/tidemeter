import { isIP } from "node:net";
import { NextRequest, NextResponse } from "next/server";
import { Forbidden, getPayload } from "payload";
import { z } from "zod";
import config from "@payload-config";
import { requireWebsiteAccess } from "@/lib/auth";
import { chartNotesSchema } from "@/lib/chart-notes";
import { demoChartNotes, isDemoMode } from "@/lib/demo";
import { goalSchema } from "@/lib/goal";
import { savedSegmentsSchema } from "@/lib/segments";
import { blockList, getClientIp, normalizeIp } from "@/lib/ingestion/ip";
import { list, validMask } from "@/lib/ingestion/privacy";
import { databaseText } from "@/lib/validation";

const entries = databaseText
  .max(4096, "Each privacy list accepts up to 4096 characters.")
  .transform(list);
const validName = (name: string) => !/[?&=#/*]/.test(name);
const lines = (values: string[]) => values.join("\n") || null;

const privacyFields = {
  excludedIps: entries
    .refine((ips) => {
      try {
        blockList(ips);
        return true;
      } catch {
        return false;
      }
    }, "Enter valid IPv4 or IPv6 addresses or CIDR ranges.")
    .transform(lines),
  excludedQueryParams: entries
    .refine(
      (names) => names.every((name) => name === "*" || validName(name)),
      "Enter query parameter names or * to exclude all parameters.",
    )
    .transform(lines),
  urlMasks: entries
    .refine(
      (masks) => masks.every(validMask),
      "Use path templates with placeholders, such as /orders/:id.",
    )
    .transform(lines),
  allowedEventProperties: entries
    .refine(
      (names) => names.every(validName),
      "Enter exact property names without wildcards.",
    )
    .transform((names) => names.join("\n"))
    .nullable(),
};

const settings = z
  .object({
    name: databaseText.trim().min(1, "Website name is required."),
    domain: databaseText.trim().toLowerCase().min(1, "Domain is required."),
    primaryGoal: goalSchema.nullable(),
    savedSegments: savedSegmentsSchema,
    chartNotes: chartNotesSchema,
    shareId: databaseText.nullable(),
    ...privacyFields,
  })
  .partial();

type Ctx = { params: Promise<{ publicId: string }> };

/**
 * Dashboard-facing website endpoint keyed by the public id so the numeric row
 * id never reaches the browser. Authorization is enforced by
 * `requireWebsiteAccess`; the resolved numeric id is used internally only.
 */
export async function GET(req: NextRequest, { params }: Ctx) {
  const { publicId } = await params;
  const auth = await requireWebsiteAccess(publicId);
  if ("error" in auth) return auth.error;
  const payload = await getPayload({ config });
  const w = await payload.findByID({
    collection: "websites",
    id: auth.websiteId,
    overrideAccess: true,
    depth: 0,
    showHiddenFields: auth.isOwner,
  });
  const ip = normalizeIp(getClientIp(req.headers));
  return NextResponse.json(
    {
      name: w.name,
      domain: w.domain,
      savedSegments: w.savedSegments ?? [],
      chartNotes: isDemoMode() ? demoChartNotes() : (w.chartNotes ?? []),
      shareId: auth.canEdit ? (w.shareId ?? null) : null,
      canDeleteHistory: auth.isOwner,
      ...(auth.isOwner && {
        excludedIps: w.excludedIps ?? "",
        excludedQueryParams: w.excludedQueryParams ?? "",
        urlMasks: w.urlMasks ?? "",
        allowedEventProperties: w.allowedEventProperties ?? null,
        defaultEventProperties: list(process.env.ALLOWED_EVENT_PROPERTIES).join(
          ", ",
        ),
        currentIp: isIP(ip) ? ip : null,
      }),
    },
    {
      headers: {
        "Cache-Control": "private, no-store",
        ETag: `"${w.updatedAt}"`,
      },
    },
  );
}

export async function PATCH(req: NextRequest, { params }: Ctx) {
  const { publicId } = await params;
  const body = await req.json().catch(() => null);
  const editingPrivacy =
    body !== null &&
    typeof body === "object" &&
    Object.keys(privacyFields).some((key) => key in body);
  const auth = await requireWebsiteAccess(
    publicId,
    editingPrivacy ? "owner" : "write",
  );
  if ("error" in auth) return auth.error;
  // The dashboard replaces a shared list. Reject saves from an outdated tab.
  const revision = req.headers.get("if-match");
  if (revision && revision !== `"${auth.websiteUpdatedAt}"`) {
    return NextResponse.json(
      { error: "Website settings changed" },
      { status: 412 },
    );
  }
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
      // Only the owner-authorized path may write hidden privacy fields.
      overrideAccess: editingPrivacy,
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
