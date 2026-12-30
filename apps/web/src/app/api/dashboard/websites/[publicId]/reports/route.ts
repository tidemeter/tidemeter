import { NextResponse } from "next/server";
import { getPayload } from "payload";
import config from "@payload-config";
import { requireWebsiteAccess } from "@/lib/auth";
import { isDemoMode } from "@/lib/demo";
import { emailConfigured } from "@/lib/email";
import {
  reportSettingsSchema,
  saveReportSettings,
} from "@/lib/reports/settings";

type Context = { params: Promise<{ publicId: string }> };

export async function PUT(request: Request, { params }: Context) {
  if (isDemoMode()) {
    return NextResponse.json({ error: "Demo is read-only." }, { status: 403 });
  }

  // Each viewer can only subscribe their own account.
  const auth = await requireWebsiteAccess((await params).publicId);
  if ("error" in auth) return auth.error;
  if (!emailConfigured()) {
    return NextResponse.json(
      { error: "Email is not configured." },
      { status: 503 },
    );
  }

  const parsed = reportSettingsSchema.safeParse(
    await request.json().catch(() => null),
  );
  if (!parsed.success) {
    return NextResponse.json(
      { error: "Choose up to five distinct event names or exact page paths." },
      { status: 400 },
    );
  }

  try {
    const payload = await getPayload({ config });
    await saveReportSettings(
      payload,
      Number(auth.user.id),
      Number(auth.websiteId),
      parsed.data,
    );
    return NextResponse.json(parsed.data);
  } catch {
    // Database errors can include the submitted event names and page paths.
    console.error("[reports] Failed to save report preferences.");
    return NextResponse.json(
      { error: "Could not save your report preferences." },
      { status: 500 },
    );
  }
}
