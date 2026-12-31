import { NextResponse } from "next/server";
import { getDashboardUser } from "./dashboard";
import { isDemoMode } from "./demo";
import { getAccessibleWebsite } from "./websites";

type AuthSuccess = {
  user: { id: string; roles: string[] };
  canEdit: boolean;
  isOwner: boolean;
  /** Canonical numeric website id that analytics data is keyed by. */
  websiteId: string;
  websiteUpdatedAt: string;
  isActive: boolean;
  domain: string;
};
type AuthFailure = { error: NextResponse };
type AuthResult = AuthSuccess | AuthFailure;

/**
 * Authenticate the current request and check the requested website permission.
 *
 * `param` may be the public tracking id (`publicId`) or a legacy numeric row
 * id. On success returns the user plus the canonical numeric `websiteId` to use
 * for analytics queries; on failure returns a NextResponse to return directly.
 */
export async function requireWebsiteAccess(
  param: string,
  access: "read" | "write" | "owner" = "read",
): Promise<AuthResult> {
  if (isDemoMode() && access !== "read") {
    return {
      error: NextResponse.json({ error: "Demo is read-only" }, { status: 403 }),
    };
  }

  const user = await getDashboardUser();
  if (!user) {
    return {
      error: NextResponse.json({ error: "Unauthorized" }, { status: 401 }),
    };
  }

  const site = await getAccessibleWebsite(user, param);
  if (
    !site ||
    (access === "write" && !site.canEdit) ||
    (access === "owner" && !site.isOwner)
  ) {
    return {
      error: NextResponse.json({ error: "Forbidden" }, { status: 403 }),
    };
  }

  return {
    user: { id: String(user.id), roles: user.roles ?? [] },
    websiteId: String(site.website.id),
    websiteUpdatedAt: site.website.updatedAt,
    isActive: site.website.isActive !== false,
    domain: site.website.domain,
    canEdit: site.canEdit,
    isOwner: site.isOwner,
  };
}
