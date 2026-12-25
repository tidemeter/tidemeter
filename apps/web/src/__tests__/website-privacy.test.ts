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
  domain: "example.com",
  createdBy: 8,
};
const ctx = { params: Promise.resolve({ publicId: "first" }) };
const url = "https://analytics.test/api/dashboard/websites/first";
const headers = { "x-forwarded-for": "203.0.113.42:1234, 192.0.2.1" };

function patch(settings: Record<string, unknown>) {
  return PATCH(
    new NextRequest(url, {
      method: "PATCH",
      body: JSON.stringify(settings),
    }),
    ctx,
  );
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

it("rejects invalid database text before writing website settings", async () => {
  for (const fields of [
    { name: "site\0name" },
    { domain: "example\0.com" },
    { shareId: "share\0id" },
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
});

it("lets team admins edit general settings and sharing", async () => {
  teamMember("admin");
  const response = await GET(new NextRequest(url, { headers }), ctx);
  const data = await response.json();
  expect(data).toMatchObject({
    shareId: "shared-link",
    canDeleteHistory: false,
  });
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

it("matches existing mixed-case domains and their subdomains only", async () => {
  mocks.find.mockResolvedValue({ docs: [{ ...site, domain: "Example.COM" }] });
  const ip = "192.0.2.1";
  expect((await collect("first", ip)).status).toBe(202);
  expect((await collect("first", ip, "https://shop.example.com")).status).toBe(
    202,
  );
  expect((await collect("first", ip, "https://notexample.com")).status).toBe(
    403,
  );
  expect(mocks.add).toHaveBeenCalledTimes(2);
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
