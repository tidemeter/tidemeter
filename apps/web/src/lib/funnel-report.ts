import { getPayload } from "payload";
import config from "@payload-config";
import type { StatsFilter, VisitorSegment } from "@tidemeter/analytics";
import { isWebsiteRowId } from "./validation";

// Callers authorize the site first. Restrict the lookup itself to that site,
// including when an individual funnel ID comes from a bookmarked link.
export async function siteFunnels(websiteId: string, funnelId?: string) {
  const payload = await getPayload({ config });
  const { docs } = await payload.find({
    collection: "funnels",
    where: {
      website: { equals: Number(websiteId) },
      ...(funnelId && { id: { equals: Number(funnelId) } }),
    },
    select: { name: true, steps: true },
    pagination: false,
    depth: 0,
  });
  return docs;
}

export interface JourneyParams {
  funnelId?: string;
  step?: string;
  outcome?: string;
  page?: string;
  pageSize?: string;
  search?: string;
}

export async function visitorSegment(
  websiteId: string,
  domain: string,
  filters: StatsFilter[],
  { funnelId, step, outcome }: JourneyParams,
): Promise<VisitorSegment | null> {
  if (funnelId === undefined && step === undefined && outcome === undefined) {
    return { domain, filters };
  }
  if (
    !funnelId ||
    !isWebsiteRowId(funnelId) ||
    !step ||
    !/^[1-9]\d*$/.test(step) ||
    (outcome !== "reached" && outcome !== "dropped")
  ) {
    return null;
  }

  const [funnel] = await siteFunnels(websiteId, funnelId);
  const position = Number(step);
  if (!funnel || position > funnel.steps.length) return null;
  if (outcome === "dropped" && position === funnel.steps.length) return null;
  return {
    domain,
    filters,
    funnel: { steps: funnel.steps, step: position, outcome },
  };
}

export function visitorPagination({ page, pageSize, search }: JourneyParams) {
  return {
    page: Math.max(1, parseInt(page ?? "", 10) || 1),
    pageSize: Math.min(100, Math.max(1, parseInt(pageSize ?? "", 10) || 25)),
    search: typeof search === "string" && search ? search : undefined,
  };
}
