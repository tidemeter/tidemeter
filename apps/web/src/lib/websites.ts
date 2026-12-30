import { getPayload, type Payload } from "payload";
import { redirect } from "next/navigation";
import config from "@payload-config";
import type { User, Website } from "@/payload-types";
import { isWebsiteRowId } from "@/lib/validation";
import { getWebsitePermissions } from "@/lib/website-access";
import { getDashboardUser, getDashboardWebsites } from "./dashboard";
import { isDemoMode } from "./demo";

/**
 * Resolve a route/API identifier to its website record.
 *
 * Accepts the public tracking id (`publicId`) or — for backward compatibility
 * with links, bookmarks and snippets created before `publicId` existed — the
 * legacy numeric row id. Returns `null` when no website matches.
 *
 * Analytics data is keyed by the numeric row id, so callers that need to query
 * analytics should use `String(website.id)` from the returned record.
 */
async function resolveWebsite(
  payload: Payload,
  param: string,
): Promise<Website | null> {
  // Resolve by public id first so a public id always wins; only fall back to
  // the legacy numeric row id when nothing matches. This removes any ambiguity
  // between a public id and another website's numeric id.
  const byPublicId = await payload.find({
    collection: "websites",
    where: { publicId: { equals: param } },
    limit: 1,
    depth: 0,
  });
  if (byPublicId.docs[0]) return byPublicId.docs[0] as Website;

  if (isWebsiteRowId(param)) {
    const byId = await payload.find({
      collection: "websites",
      where: { id: { equals: param } },
      limit: 1,
      depth: 0,
    });
    if (byId.docs[0]) return byId.docs[0] as Website;
  }

  return null;
}

export async function getAccessibleWebsite(user: User, param: string) {
  if (isDemoMode()) {
    const [website] = await getDashboardWebsites(user);
    return website?.publicId === param
      ? { website, canEdit: false, isOwner: false }
      : null;
  }

  const payload = await getPayload({ config });
  const website = await resolveWebsite(payload, param);
  if (!website) return null;
  const permissions = await getWebsitePermissions(payload, user, website);
  return permissions ? { website, ...permissions } : null;
}

export type WebsitePageAccess = {
  website: Pick<
    Website,
    | "id"
    | "publicId"
    | "name"
    | "domain"
    | "isActive"
    | "primaryGoal"
    | "savedSegments"
    | "chartNotes"
    | "updatedAt"
  >;
  canEdit: boolean;
  /** Canonical numeric id that analytics data is keyed by. */
  numericId: string;
  /** Public tracking id used in client-side links and APIs. */
  publicId: string;
};

/**
 * Authenticate the current request and authorize access to `param`'s website
 * for a server-rendered dashboard page.
 *
 * Returns `null` when the user is unauthenticated, the website does not exist,
 * or the user is not allowed to access it — callers should treat all three the
 * same (e.g. `notFound()`) so the public, non-secret tracking id cannot be used
 * to probe for other tenants' websites.
 *
 * `canonicalSuffix` is the part of the path after the website segment (e.g.
 * "/visitors"). When a legacy numeric id is used, the authorized request is
 * redirected to the canonical `/{publicId}{canonicalSuffix}` URL.
 */
export async function requireWebsitePageAccess(
  param: string,
  canonicalSuffix = "",
): Promise<WebsitePageAccess | null> {
  const user = await getDashboardUser();
  if (!user) return null;

  const access = await getAccessibleWebsite(user, param);
  if (!access) return null;
  const { website, canEdit } = access;

  const publicId = String(website.publicId ?? website.id);
  // Send legacy numeric URLs to the canonical public-id URL.
  if (param !== publicId) redirect(`/${publicId}${canonicalSuffix}`);

  return {
    website,
    canEdit,
    numericId: String(website.id),
    publicId,
  };
}
