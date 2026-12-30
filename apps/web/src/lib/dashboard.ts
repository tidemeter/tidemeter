import { cache } from "react";
import { headers } from "next/headers";
import { getPayload } from "payload";
import { refreshDemoDates } from "@tidemeter/analytics";
import config from "@payload-config";
import type { User } from "@/payload-types";
import {
  demoChartNotes,
  findDemoUser,
  findDemoWebsite,
  getDemoDatabaseUrl,
  isDemoMode,
} from "./demo";

// Only the dashboard uses the demo identity. It never authenticates a Payload
// request or creates a session. React shares these lookups within one render.
export const getDashboardUser = cache(async () => {
  const payload = await getPayload({ config });
  if (isDemoMode()) return findDemoUser(payload);
  const { user } = await payload.auth({ headers: await headers() });
  return user;
});

let lastDemoRefresh = "";

export const getDashboardWebsites = cache(async (user: User | null) => {
  if (!user) return [];
  const payload = await getPayload({ config });
  if (!isDemoMode()) {
    const { docs } = await payload.find({
      collection: "websites",
      select: {
        publicId: true,
        name: true,
        domain: true,
        isActive: true,
        updatedAt: true,
      },
      limit: 100,
      depth: 0,
      user,
      overrideAccess: false,
    });
    return docs;
  }

  const site = await findDemoWebsite(payload, user);
  if (!site) return [];

  // Refresh on the first visit each UTC day, even if the server never restarts.
  const today = new Date().toISOString().slice(0, 10);
  if (lastDemoRefresh !== today) {
    await refreshDemoDates(getDemoDatabaseUrl(), String(site.id));
    lastDemoRefresh = today;
  }
  return [{ ...site, chartNotes: demoChartNotes() }];
});

// Only send the fields used by the dashboard to client components.
export const getDashboard = cache(async () => {
  const user = await getDashboardUser();
  const sites = await getDashboardWebsites(user);
  const demo = isDemoMode();
  const websites = sites.map((site) => ({
    id: String(site.publicId ?? site.id),
    name: site.name,
    domain: site.domain,
    isActive: site.isActive ?? true,
  }));

  return {
    user: user && {
      id: String(user.id),
      email: user.email,
      displayName: user.displayName ?? undefined,
      roles: user.roles ?? [],
    },
    websites,
    demo,
  };
});
