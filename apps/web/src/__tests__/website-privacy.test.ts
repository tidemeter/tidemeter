import { NextRequest } from "next/server";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import {
  DELETE,
  GET,
  PATCH,
} from "@/app/api/dashboard/websites/[publicId]/route";
import { POST } from "@/app/api/collect/route";
import { invalidateWebsiteCache } from "@/lib/website-cache";

const mocks = vi.hoisted(() => ({
  find: vi.fn(),
  findByID: vi.fn(),
  update: vi.fn(),
  delete: vi.fn(),
  link: vi.fn(),
  add: vi.fn(),
}));
vi.mock("@payload-config", () => ({ default: {} }));
vi.mock("payload", () => ({
  getPayload: () => mocks,
  Forbidden: class extends Error {},
}));
vi.mock("@/lib/dashboard", () => ({ getDashboardUser: () => ({ id: 8 }) }));
vi.mock("@/lib/ingestion/buffer", () => ({ eventBuffer: { add: mocks.add } }));
vi.mock("@/lib/analytics", () => ({
  getAnalyticsRepository: () => ({ linkVisitorIdentity: mocks.link }),
}));

const site = {
  id: 1,
  updatedAt: "2026-01-02T00:00:00Z",
  domain: "example.com",
  createdBy: 8,
  excludedIps: "203.0.113.42\n2001:db8:1::/48",
};
const ctx = { params: Promise.resolve({ publicId: "first" }) };
const url = "https://analytics.test/api/dashboard/websites/first";
const headers = { "x-forwarded-for": "203.0.113.42:1234, 192.0.2.1" };
const email = { property: "channel", operator: "eq", value: "Email" };
const segment = { name: "Newsletter", filters: [email] };

function patch(settings: Record<string, unknown>, revision?: string) {
  return PATCH(
    new NextRequest(url, {
      method: "PATCH",
      headers: revision ? { "If-Match": `"${revision}"` } : undefined,
      body: JSON.stringify(settings),
    }),
    ctx,
  );
}

function save(excludedIps: unknown) {
  return patch({ excludedIps });
}

beforeEach(() => {
  vi.stubEnv("DEMO_MODE", "false");
  vi.stubEnv("TRUSTED_PROXY_HOPS", "2");
  mocks.find.mockResolvedValue({ docs: [site] });
  mocks.findByID.mockResolvedValue(site);
  mocks.update.mockResolvedValue(site);
});

afterEach(() => {
  invalidateWebsiteCache();
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
  vi.resetAllMocks();
});

it("prevents an outdated dashboard from replacing another editor's segments", async () => {
  const data = { savedSegments: [segment] };
  expect((await patch(data, "2026-01-01T00:00:00Z")).status).toBe(412);
  expect(mocks.update).not.toHaveBeenCalled();
  expect((await patch(data, site.updatedAt)).status).toBe(200);
});

it("rejects invalid database text before writing website settings", async () => {
  for (const fields of [
    { name: "site\0name" },
    { domain: "example\0.com" },
    { shareId: "share\0id" },
    { excludedQueryParams: "invite\0code" },
    { allowedEventProperties: "plan\uD800" },
  ]) {
    expect((await patch(fields)).status).toBe(400);
  }
  expect(mocks.update).not.toHaveBeenCalled();
  expect((await patch({ name: "Tide 🌊" })).status).toBe(200);
});

it("trims names, lowercases domains and rejects blank values", async () => {
  for (const value of ["", "  \t "]) {
    expect((await patch({ name: value })).status).toBe(400);
    expect((await patch({ domain: value })).status).toBe(400);
  }
  expect(mocks.update).not.toHaveBeenCalled();

  const response = await patch({ name: "  My Site ", domain: " Site.TEST " });
  expect(response.status).toBe(200);
  expect(mocks.update.mock.calls[0][0].data).toEqual({
    name: "My Site",
    domain: "site.test",
  });
});

it("keeps database parameters out of settings errors and logs", async () => {
  const log = vi.spyOn(console, "error").mockImplementation(() => {});
  const detail = "params: 203.0.113.42, private-share-link";
  mocks.update.mockRejectedValueOnce(new Error(detail));
  const response = await patch({ name: "Updated" });
  expect(response.status).toBe(500);
  expect(await response.text()).not.toContain(detail);
  expect(log.mock.calls.flat().join(" ")).not.toContain(detail);
});

it("shows the owner's address, validates and clears the site list", async () => {
  const response = await GET(new NextRequest(url, { headers }), ctx);
  expect(await response.json()).toMatchObject({
    currentIp: "203.0.113.42",
    excludedIps: site.excludedIps,
  });
  const missing = await GET(new NextRequest(url), ctx);
  expect((await missing.json()).currentIp).toBeNull();
  for (const invalid of ["203.0.113.1/33", "invalid", "a".repeat(4097), null]) {
    expect((await save(invalid)).status).toBe(400);
  }
  expect(mocks.update).not.toHaveBeenCalled();
  expect(
    (await save("203.0.113.42, 2001:db8:1::/48\n203.0.113.42")).status,
  ).toBe(200);
  expect(mocks.update.mock.calls[0][0].data.excludedIps).toBe(site.excludedIps);
  await save("");
  expect(mocks.update.mock.calls[1][0].data.excludedIps).toBeNull();
});

function teamMember(role: "owner" | "admin" | "viewer") {
  const teamSite = { ...site, team: 42, shareId: "shared-link" };
  mocks.findByID.mockResolvedValue(teamSite);
  mocks.find.mockImplementation(({ collection }) =>
    collection === "websites"
      ? { docs: [teamSite] }
      : { docs: [{ role }], totalDocs: 1 },
  );
}

it("keeps team viewers read-only even when they created the site", async () => {
  teamMember("viewer");
  for (const change of [
    { name: "Changed" },
    { domain: "other.example" },
    { shareId: "new-link" },
    { shareId: null },
    { primaryGoal: { type: "event", value: "signup" } },
    { primaryGoal: null },
    { savedSegments: [] },
    { chartNotes: [] },
    { urlMasks: "/orders/:id" },
  ]) {
    expect((await patch(change)).status).toBe(403);
  }
  expect(
    (await DELETE(new NextRequest(url, { method: "DELETE" }), ctx)).status,
  ).toBe(403);
  expect(mocks.update).not.toHaveBeenCalled();
  expect(mocks.delete).not.toHaveBeenCalled();
  const response = await GET(new NextRequest(url, { headers }), ctx);
  expect(response.status).toBe(200);
  const data = await response.json();
  expect(data).toMatchObject({
    domain: site.domain,
    shareId: null,
    canDeleteHistory: false,
  });
  expect(data).not.toHaveProperty("excludedIps");
});

it("shares website segments with viewers and lets admins save and clear them", async () => {
  teamMember("viewer");
  mocks.findByID.mockResolvedValueOnce({ ...site, savedSegments: [segment] });
  const response = await GET(new NextRequest(url), ctx);
  expect(await response.json()).toMatchObject({ savedSegments: [segment] });

  teamMember("admin");
  for (const savedSegments of [[segment], []]) {
    expect((await patch({ savedSegments })).status).toBe(200);
    expect(mocks.update).toHaveBeenLastCalledWith(
      expect.objectContaining({
        id: String(site.id),
        data: { savedSegments },
        overrideAccess: false,
      }),
    );
  }
});

it("rejects duplicate names or filter lists, invalid filters and saved dates", async () => {
  for (const savedSegments of [
    [segment, { name: " newsletter ", filters: [{ ...email, value: "Paid" }] }],
    [
      segment,
      {
        name: "Email",
        filters: [{ value: "Email", operator: "eq", property: "channel" }],
      },
    ],
    [{ ...segment, name: "  " }],
    [{ ...segment, from: "2026-01-01" }],
    [{ ...segment, filters: [] }],
    [{ ...segment, filters: Array(11).fill(email) }],
    [{ ...segment, filters: [{ ...email, property: "unknown" }] }],
    [{ ...segment, filters: [{ ...email, operator: "like" }] }],
    [{ ...segment, filters: [{ ...email, value: "bad\0value" }] }],
  ]) {
    expect((await patch({ savedSegments })).status).toBe(400);
  }
  expect(mocks.update).not.toHaveBeenCalled();
});

it("shares chart notes with viewers and lets editors replace the current list", async () => {
  const date = "2024-02-29";
  const note = { date, text: "Pricing launch" };
  teamMember("viewer");
  mocks.findByID.mockResolvedValueOnce({ ...site, chartNotes: [note] });
  const response = await GET(new NextRequest(url), ctx);
  expect(await response.json()).toMatchObject({ chartNotes: [note] });

  teamMember("admin");
  const data = { chartNotes: [note, { date, text: " Newsletter " }] };
  expect((await patch(data, "old")).status).toBe(412);
  expect(mocks.update).not.toHaveBeenCalled();
  expect((await patch(data, site.updatedAt)).status).toBe(200);
  expect(mocks.update).toHaveBeenCalledWith(
    expect.objectContaining({
      id: String(site.id),
      data: { chartNotes: [note, { date, text: "Newsletter" }] },
      overrideAccess: false,
    }),
  );
  expect((await patch({ chartNotes: [] })).status).toBe(200);
  expect(mocks.update.mock.lastCall?.[0].data).toEqual({ chartNotes: [] });
});

it("rejects malformed, duplicate or excessive chart notes", async () => {
  const note = { date: "2026-02-28", text: "Launch" };
  for (const chartNotes of [
    [{ ...note, date: "2026-02-29" }],
    [{ ...note, date: "2026-02-28T00:00:00Z" }],
    [{ ...note, text: "  " }],
    [{ ...note, text: "bad\0value" }],
    [{ ...note, text: "a".repeat(201) }],
    [{ ...note, websiteId: 2 }],
    [note, { ...note, text: " Launch " }],
    Array.from({ length: 101 }, (_, i) => ({ ...note, text: String(i) })),
  ]) {
    expect((await patch({ chartNotes })).status).toBe(400);
  }
  expect(mocks.update).not.toHaveBeenCalled();
});

it("allows a team admin to set, replace and clear the primary goal", async () => {
  teamMember("admin");
  for (const primaryGoal of [
    { type: "event", value: "signup" },
    { type: "page", value: "/welcome" },
    null,
  ]) {
    expect((await patch({ primaryGoal })).status).toBe(200);
    expect(mocks.update).toHaveBeenLastCalledWith({
      collection: "websites",
      id: String(site.id),
      user: expect.objectContaining({ id: "8" }),
      data: { primaryGoal },
      overrideAccess: false,
    });
  }
});

it("rejects malformed or reserved primary goals before saving settings", async () => {
  for (const primaryGoal of [
    { type: "event", value: "signup", extra: true },
    { type: "event", value: "  " },
    { type: "event", value: "pageview" },
    { type: "event", value: "identify" },
    { type: "event", value: "a".repeat(256) },
    { type: "event", value: "bad\0name" },
    { type: "page", value: "welcome" },
    { type: "page", value: "/welcome?token=private" },
    { type: "page", value: "/ok#hash" },
    { type: "page", value: "/" + "a".repeat(2048) },
    { type: "unknown", value: "/welcome" },
  ]) {
    expect((await patch({ primaryGoal })).status).toBe(400);
  }
  expect(mocks.update).not.toHaveBeenCalled();
});

it("lets team admins edit general settings and sharing but keeps privacy owner-only", async () => {
  teamMember("admin");
  const response = await GET(new NextRequest(url, { headers }), ctx);
  const data = await response.json();
  expect(data).toMatchObject({
    shareId: "shared-link",
    canDeleteHistory: false,
  });
  expect(data).not.toHaveProperty("excludedIps");
  expect(
    (await patch({ name: "Updated", domain: "other.example", shareId: null }))
      .status,
  ).toBe(200);
  expect(mocks.update).toHaveBeenCalledWith(
    expect.objectContaining({
      user: expect.objectContaining({ id: "8" }),
      overrideAccess: false,
    }),
  );
  expect((await save("")).status).toBe(403);
  expect(
    (await patch({ name: "Mixed", allowedEventProperties: "email" })).status,
  ).toBe(403);
  expect(mocks.update).toHaveBeenCalledOnce();
});

it("lets team owners save general and privacy settings together", async () => {
  teamMember("owner");
  const response = await GET(new NextRequest(url, { headers }), ctx);
  expect(await response.json()).toMatchObject({
    excludedIps: site.excludedIps,
    canDeleteHistory: true,
  });
  expect(
    (await patch({ name: "Updated", allowedEventProperties: "plan" })).status,
  ).toBe(200);
  expect(mocks.update).toHaveBeenCalledOnce();
});

function collect(
  websiteId: string,
  ip: string,
  origin = "https://example.com",
) {
  return POST(
    new NextRequest("https://analytics.test/api/collect", {
      method: "POST",
      headers: {
        origin,
        "x-forwarded-for": ip + ", 192.0.2.1",
      },
      body: JSON.stringify({ websiteId, url: "/", userId: "account" }),
    }),
  );
}

it("stores the validated hostname for relative URLs on the site and its subdomains", async () => {
  mocks.find.mockResolvedValue({ docs: [{ ...site, domain: "Example.COM" }] });
  const ip = "192.0.2.1";
  expect((await collect("first", ip)).status).toBe(202);
  expect(
    (await collect("first", ip, "https://APP.example.com:8443")).status,
  ).toBe(202);
  expect((await collect("first", ip, "https://docs.example.com")).status).toBe(
    202,
  );
  expect((await collect("first", ip, "https://notexample.com")).status).toBe(
    403,
  );
  expect(mocks.add.mock.calls.map(([event]) => event)).toMatchObject([
    { hostname: "example.com", urlPath: "/" },
    { hostname: "app.example.com", urlPath: "/" },
    { hostname: "docs.example.com", urlPath: "/" },
  ]);
});

it("distinguishes invalid privacy configuration from an unknown website", async () => {
  vi.stubEnv("URL_MASKS", "/orders/*");
  expect((await collect("first", "192.0.2.1")).status).toBe(500);
  vi.stubEnv("URL_MASKS", "");
  mocks.find.mockResolvedValue({ docs: [] });
  expect((await collect("missing", "192.0.2.1")).status).toBe(403);
  expect(mocks.add).not.toHaveBeenCalled();
  expect(mocks.link).not.toHaveBeenCalled();
});

it("only looks up legacy IDs that fit the website's integer column", async () => {
  mocks.find.mockResolvedValue({ docs: [] });
  expect((await collect("2147483648", "192.0.2.1")).status).toBe(403);
  expect(mocks.find).toHaveBeenCalledOnce();
  expect((await collect("2147483647", "192.0.2.1")).status).toBe(403);
  expect(mocks.find).toHaveBeenCalledTimes(3);

  // A numeric public ID is still a valid tracking ID.
  mocks.find.mockResolvedValueOnce({ docs: [site] });
  expect((await collect("1234567890123456", "192.0.2.1")).status).toBe(202);
  expect(mocks.add).toHaveBeenCalledOnce();
});

it("applies exclusions only on the matching website, including cached visits", async () => {
  expect((await collect("first", "203.0.113.42")).status).toBe(202);
  await collect("first", "2001:db8:1::5");
  expect(mocks.find).toHaveBeenCalledOnce();
  expect(mocks.add).not.toHaveBeenCalled();
  expect(mocks.link).not.toHaveBeenCalled();
  mocks.find.mockResolvedValue({
    docs: [{ ...site, id: 2, excludedIps: null }],
  });
  await collect("second", "203.0.113.42");
  expect(mocks.add).toHaveBeenCalledWith(
    expect.objectContaining({ websiteId: "2" }),
  );
  expect(mocks.link).toHaveBeenCalledOnce();
});

it("validates website rules and distinguishes dropping all properties from resetting to the server list", async () => {
  for (const invalid of [
    { urlMasks: "/orders/123" },
    { excludedQueryParams: "token=value" },
    { allowedEventProperties: "*" },
    { allowedEventProperties: ["plan"] },
  ]) {
    expect((await patch(invalid)).status).toBe(400);
  }
  expect(mocks.update).not.toHaveBeenCalled();
  await patch({
    urlMasks: "/orders/:id",
    excludedQueryParams: "*",
    allowedEventProperties: "",
  });
  expect(mocks.update.mock.calls[0][0].data).toEqual({
    urlMasks: "/orders/:id",
    excludedQueryParams: "*",
    allowedEventProperties: "",
  });
  await patch({ allowedEventProperties: null });
  expect(mocks.update.mock.calls[1][0].data).toEqual({
    allowedEventProperties: null,
  });
});

it("filters incoming events using only the rules for the resolved website", async () => {
  vi.stubEnv("ALLOWED_EVENT_PROPERTIES", "plan");
  const custom = {
    ...site,
    excludedQueryParams: "preview",
    urlMasks: "/orders/:id",
    allowedEventProperties: "amount",
  };
  mocks.find.mockResolvedValue({ docs: [custom] });
  const endpoint = "https://analytics.test/api/collect";
  const headers = {
    origin: "https://example.com",
    "x-forwarded-for": "192.0.2.42, 192.0.2.1",
  };
  const send = (websiteId: string) =>
    POST(
      new NextRequest(endpoint, {
        method: "POST",
        headers,
        body: JSON.stringify({
          websiteId,
          url: "/orders/123?preview=one&sort=asc",
          name: "checkout",
          data: { amount: 10, plan: "pro" },
          rules: { excludedParams: [], masks: [], properties: ["plan"] },
        }),
      }),
    );
  expect((await send("first")).status).toBe(202);
  expect(mocks.add.mock.calls[0][0]).toMatchObject({
    urlPath: "/orders/:id",
    urlQuery: "sort=asc",
    customData: { amount: 10 },
  });
  expect(mocks.add.mock.calls[0][0].customData).not.toHaveProperty("plan");
  mocks.find.mockResolvedValue({ docs: [{ ...site, id: 2 }] });
  await send("second");
  expect(mocks.add.mock.calls[1][0]).toMatchObject({
    urlPath: "/orders/123",
    urlQuery: "preview=one&sort=asc",
    customData: { plan: "pro" },
  });
});
