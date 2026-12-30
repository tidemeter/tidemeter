import { NextRequest } from "next/server";
import type { Payload } from "payload";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const payload = vi.hoisted(() => ({
  auth: vi.fn(),
  find: vi.fn(),
  findByID: vi.fn(),
  create: vi.fn(),
  update: vi.fn(),
  delete: vi.fn(),
}));
const refreshDemoDates = vi.hoisted(() => vi.fn());
const backfillDemoSignupPlans = vi.hoisted(() => vi.fn());
vi.mock("@tidemeter/analytics", () => ({
  backfillDemoSignupPlans,
  refreshDemoDates,
  hasAnalyticsData: async () => true,
}));
vi.mock("payload", () => ({ getPayload: () => payload }));
vi.mock("@payload-config", () => ({ default: {} }));
vi.mock("next/headers", () => ({ headers: () => new Headers() }));

import {
  DELETE,
  GET,
  PATCH,
} from "@/app/api/dashboard/websites/[publicId]/route";
import { POST } from "@/app/api/dashboard/websites/[publicId]/funnels/route";
import { requireWebsiteAccess } from "@/lib/auth";
import { getDashboard } from "@/lib/dashboard";
import { DEMO_DOMAIN, DEMO_EMAIL } from "@/lib/demo";
import { generateSampleTraffic, seedDemoData } from "@/lib/seed-demo";
import { requireWebsitePageAccess } from "@/lib/websites";
import { proxy } from "@/proxy";

const user = { id: 7, email: DEMO_EMAIL, roles: ["user"] };
const sample = { id: 23, publicId: "samplePublicSite", domain: DEMO_DOMAIN };

beforeEach(() => {
  vi.stubEnv("DEMO_MODE", "true");
  vi.stubEnv("ANALYTICS_DATABASE_URL", "postgres://demo");
  payload.find.mockImplementation(({ collection }) => ({
    docs: collection === "users" ? [user] : [sample],
  }));
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllEnvs();
  vi.resetAllMocks();
});

describe("public demo", () => {
  it("adds the goal, segment and dated notes once to existing demo sites", async () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-03-08T01:00:00Z"));
    const primaryGoal = { type: "event", value: "signup" };
    const chartNotes = [
      { date: "2026-02-24", text: "Launched the new pricing page" },
      { date: "2026-03-04", text: "Sent the product newsletter" },
    ];
    const savedSegments = [
      {
        name: "Mobile email visits to pricing",
        filters: [
          { property: "device_type", operator: "eq", value: "mobile" },
          { property: "channel", operator: "eq", value: "Email" },
          { property: "url_path", operator: "eq", value: "/pricing" },
        ],
      },
    ];
    const site = { ...sample };
    payload.update.mockImplementation(({ data }) => Object.assign(site, data));
    payload.find.mockImplementation(({ collection }) => {
      if (collection === "users") return { docs: [user] };
      return { docs: collection === "websites" ? [site] : [] };
    });
    await seedDemoData(payload as unknown as Payload);
    await seedDemoData(payload as unknown as Payload);
    expect(backfillDemoSignupPlans).toHaveBeenCalledWith(
      "postgres://demo",
      String(site.id),
    );
    expect(payload.update).toHaveBeenCalledOnce();
    expect(payload.update).toHaveBeenCalledWith({
      collection: "websites",
      id: sample.id,
      data: { primaryGoal, savedSegments, chartNotes },
    });
    expect(await requireWebsitePageAccess(sample.publicId)).toMatchObject({
      website: { primaryGoal, savedSegments, chartNotes },
      canEdit: false,
    });
    vi.setSystemTime(new Date("2026-07-08T01:00:00Z"));
    const refreshed = await requireWebsitePageAccess(sample.publicId);
    expect(refreshed?.website.chartNotes?.map((note) => note.date)).toEqual([
      "2026-06-26",
      "2026-07-04",
    ]);
    expect(payload.update).toHaveBeenCalledOnce();
  });

  it("shows a signup and a drop-off for mobile email visits to pricing", () => {
    const { events, sessions } = generateSampleTraffic("23");
    const outcomes = sessions
      .filter((s) => s.device_type === "mobile" && s.utm_medium === "email")
      .map((s) => events.filter((e) => e.session_id === s.id))
      .filter((steps) => steps.some((e) => e.url_path === "/pricing"))
      .map((steps) => steps.some((e) => e.event_name === "signup"));
    expect(outcomes).toEqual(expect.arrayContaining([true, false]));
  });

  it("includes plans on signups and campaign tags on landing pages", () => {
    const { events } = generateSampleTraffic("23");
    const signups = events.filter((event) => event.event_name === "signup");
    expect(events[0]).toMatchObject({
      utm_campaign: "launch",
      utm_content: "video",
      utm_term: "features",
      custom_data: null,
    });
    expect(signups[0]).toMatchObject({
      session_id: events[0].session_id,
      utm_campaign: "",
      custom_data: { plan: "pro" },
    });
    expect(new Set(signups.map((event) => event.custom_data?.plan))).toEqual(
      new Set(["free", "pro", "team"]),
    );
    expect(
      events.some((event) => event.referrer_domain === "chatgpt.com"),
    ).toBe(true);
  });

  it("uses daily visitor IDs and links returning accounts across days", () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2030-01-03T00:12:00Z"));
    const { events, identityLinks } = generateSampleTraffic("23");
    const days = new Map<string, number>();
    for (const event of events) {
      const date = Math.floor(event.timestamp.getTime() / 86_400_000);
      const previous = days.get(event.visitor_id);
      if (previous) expect(previous).toBe(date);
      days.set(event.visitor_id, date);
    }

    const linked = new Set(identityLinks.map((link) => link.visitor_id));
    expect(linked.size).toBe(identityLinks.length);
    expect(linked.size).toBeLessThan(days.size);
    const firstAccount = identityLinks[0].user_id;
    const visits = identityLinks
      .filter((link) => link.user_id === firstAccount)
      .map((link) => days.get(link.visitor_id)!)
      .sort((a, b) => a - b);
    expect(visits[1] - visits[0]).toBe(1);
  });

  it("opens only the sample site without a login or a Payload session", async () => {
    const response = proxy(new NextRequest("https://demo.test/"));
    expect(response.status).toBe(200);
    expect(response.cookies.getAll()).toHaveLength(0);
    const dashboard = await getDashboard();
    expect(dashboard.websites).toMatchObject([
      { id: sample.publicId, domain: DEMO_DOMAIN },
    ]);
    expect(payload.auth).not.toHaveBeenCalled();
    expect(payload.find).toHaveBeenCalledWith(
      expect.objectContaining({
        collection: "websites",
        overrideAccess: false,
        where: {
          createdBy: { equals: user.id },
          team: { exists: false },
          domain: { equals: DEMO_DOMAIN },
          isActive: { equals: true },
        },
      }),
    );
  });

  it("refreshes on the first visit each day without restarting the server", async () => {
    vi.useFakeTimers();
    for (const date of [
      "2030-01-01",
      "2030-01-02",
      "2030-07-01",
      "2031-07-01",
    ]) {
      vi.setSystemTime(new Date(date));
      await getDashboard();
      await requireWebsiteAccess(sample.publicId);
    }
    expect(refreshDemoDates).toHaveBeenCalledTimes(4);
    expect(refreshDemoDates).toHaveBeenCalledWith(
      "postgres://demo",
      String(sample.id),
    );
  });

  it("uses the same site restrictions for pages and stats", async () => {
    expect(await requireWebsitePageAccess(sample.publicId)).toMatchObject({
      numericId: String(sample.id),
    });
    expect(await requireWebsiteAccess(sample.publicId)).toMatchObject({
      websiteId: String(sample.id),
    });
    for (const id of ["unrelatedWebsite", String(sample.id)]) {
      expect(await requireWebsitePageAccess(id)).toBeNull();
      expect(await requireWebsiteAccess(id)).toMatchObject({
        error: { status: 403 },
      });
    }
  });

  it("keeps owner settings and the visitor's IP out of the demo API", async () => {
    payload.findByID.mockResolvedValue({
      ...sample,
      name: "Demo Website",
      shareId: "private-link",
      chartNotes: [{ date: "2026-01-01", text: "Private note" }],
      excludedIps: "192.0.2.1",
      allowedEventProperties: "privateProperty",
    });
    const request = new NextRequest(
      `https://demo.test/api/dashboard/websites/${sample.publicId}`,
      { headers: { "x-forwarded-for": "203.0.113.12" } },
    );
    const response = await GET(request, {
      params: Promise.resolve({ publicId: sample.publicId }),
    });
    expect(await response.json()).toEqual({
      name: "Demo Website",
      domain: DEMO_DOMAIN,
      savedSegments: [],
      chartNotes: [
        { date: expect.any(String), text: "Launched the new pricing page" },
        { date: expect.any(String), text: "Sent the product newsletter" },
      ],
      shareId: null,
      canDeleteHistory: false,
    });
  });

  it("never uses an admin as the public demo user", async () => {
    payload.find.mockResolvedValueOnce({
      docs: [{ ...user, roles: ["admin"] }],
    });
    await expect(getDashboard()).rejects.toThrow("non-admin");
  });

  it.each([
    ["PATCH", PATCH],
    ["DELETE", DELETE],
    ["POST", POST],
  ] as const)(
    "rejects dashboard %s requests before accessing Payload",
    async (method, handler) => {
      const suffix = method === "POST" ? "/funnels" : "";
      const request = new NextRequest(
        `https://demo.test/api/dashboard/websites/${sample.publicId}${suffix}`,
        { method },
      );
      const result = await handler(request, {
        params: Promise.resolve({ publicId: sample.publicId }),
      });
      expect(result.status).toBe(403);
      expect(payload.find).not.toHaveBeenCalled();
    },
  );
});

describe.each([undefined, "false"])("DEMO_MODE=%s", (mode) => {
  beforeEach(() => {
    vi.stubEnv("DEMO_MODE", mode);
  });

  it("requires authentication and leaves the admin login available", async () => {
    payload.auth.mockResolvedValue({ user: null });
    const response = proxy(new NextRequest("https://demo.test/"));
    expect(response.headers.get("location")).toBe("https://demo.test/login");
    expect(proxy(new NextRequest("https://demo.test/admin")).status).toBe(200);
    expect(await requireWebsiteAccess(sample.publicId)).toMatchObject({
      error: { status: 401 },
    });
    expect(payload.find).not.toHaveBeenCalled();
  });

  it("uses the signed-in user and allows normal website edits without refreshing samples", async () => {
    const owner = { id: 8, email: "owner@example.com", roles: ["user"] };
    const site = { id: 12, publicId: "personalSite", createdBy: owner.id };
    payload.auth.mockResolvedValue({ user: owner });
    payload.find.mockResolvedValue({ docs: [site] });

    expect(await getDashboard()).toMatchObject({
      demo: false,
      user: { email: owner.email },
      websites: [{ id: site.publicId }],
    });
    expect(payload.find).toHaveBeenCalledWith(
      expect.objectContaining({
        collection: "websites",
        select: {
          publicId: true,
          name: true,
          domain: true,
          isActive: true,
          updatedAt: true,
        },
        user: owner,
        overrideAccess: false,
        limit: 100,
      }),
    );
    expect(await requireWebsiteAccess(site.publicId, "write")).toMatchObject({
      websiteId: String(site.id),
    });
    expect(refreshDemoDates).not.toHaveBeenCalled();
  });

  it("denies access to another user's personal site", async () => {
    payload.auth.mockResolvedValue({ user });
    payload.find.mockResolvedValue({ docs: [{ ...sample, createdBy: 99 }] });
    expect(await requireWebsitePageAccess(sample.publicId)).toBeNull();
    expect(await requireWebsiteAccess(sample.publicId)).toMatchObject({
      error: { status: 403 },
    });
  });

  it("enforces the collection's delete permissions even with read access", async () => {
    payload.auth.mockResolvedValue({ user });
    payload.find.mockResolvedValue({
      docs: [{ ...sample, createdBy: user.id }],
    });
    await DELETE(
      new NextRequest("https://example.test/", { method: "DELETE" }),
      {
        params: Promise.resolve({ publicId: sample.publicId }),
      },
    );
    expect(payload.delete).toHaveBeenCalledWith({
      collection: "websites",
      id: String(sample.id),
      user: { id: String(user.id), roles: user.roles },
      overrideAccess: false,
    });
  });
});
