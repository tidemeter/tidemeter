import { NextRequest } from "next/server";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { POST as collect } from "@/app/api/collect/route";
import { POST as preview } from "@/app/api/collect/test/route";
import { GET as status } from "@/app/api/dashboard/websites/[publicId]/tracking/route";
import {
  GET,
  POST,
  DELETE,
} from "@/app/api/dashboard/websites/[publicId]/tracking/test/route";
import { testLink } from "@/lib/tracking";
import { invalidateWebsiteCache } from "@/lib/website-cache";

const mocks = vi.hoisted(() => ({
  find: vi.fn(),
  user: vi.fn(),
  query: vi.fn(),
  getTrackingStatus: vi.fn(),
  linkVisitorIdentity: vi.fn(),
  add: vi.fn(),
}));
vi.mock("@payload-config", () => ({ default: {} }));
vi.mock("payload", () => ({
  getPayload: () => ({
    find: mocks.find,
    db: { pool: { query: mocks.query } },
  }),
}));
vi.mock("@/lib/dashboard", () => ({ getDashboardUser: mocks.user }));
vi.mock("@/lib/ingestion/buffer", () => ({ eventBuffer: { add: mocks.add } }));
vi.mock("@/lib/analytics", () => ({ getAnalyticsRepository: () => mocks }));

const site = {
  id: 21,
  publicId: "site",
  createdBy: 7,
  domain: "Example.com",
  isActive: true,
  allowedEventProperties: "plan",
  excludedIps: "192.0.2.9",
  urlMasks: "/orders/:id",
};
const ctx = { params: Promise.resolve({ publicId: "site" }) };
const testId = "a".repeat(32);
const event = {
  websiteId: "site",
  url: "/orders/123?email=private",
  name: "signup",
};
const test = { ...event, testId, keys: ["plan", "email", "phone"] };

function manage(method: string, token = testId) {
  return new Request(
    "https://analytics.test/api/dashboard/websites/site/tracking/test",
    {
      method,
      headers: {
        "content-type": "application/json; charset=utf-8",
        "x-tidemeter-test": token,
      },
    },
  );
}

function send(body: object, headers: Record<string, string> = {}) {
  return new NextRequest("https://analytics.test/api/collect", {
    method: "POST",
    headers: {
      origin: "https://app.example.com",
      "x-forwarded-for": "192.0.2.5",
      ...headers,
    },
    body: JSON.stringify(body),
  });
}

beforeEach(() => {
  vi.stubEnv("DEMO_MODE", "false");
  vi.stubEnv("TRUSTED_PROXY_HOPS", "1");
  mocks.user.mockReturnValue({ id: 7 });
  mocks.find.mockResolvedValue({ docs: [site] });
  mocks.query.mockResolvedValue({ rowCount: 1, rows: [] });
});
afterEach(() => {
  vi.resetAllMocks();
  vi.unstubAllEnvs();
  vi.useRealTimers();
  invalidateWebsiteCache();
});

it("uses the last 24 hours of saved data even with an accepted event still in memory", async () => {
  vi.useFakeTimers();
  vi.setSystemTime(new Date("2026-03-03T11:00:00Z"));
  const empty = {
    lastTrackerAt: null,
    lastPageviewAt: null,
    lastHostname: null,
    customEvents: 0,
    excludedProperties: 0,
  };
  mocks.getTrackingStatus.mockResolvedValue(empty);
  expect(
    (await collect(send({ ...event, name: "pageview", tracker: true }))).status,
  ).toBe(202);
  expect(mocks.add).toHaveBeenCalledOnce();
  const response = await status(manage("GET"), ctx);
  expect(mocks.getTrackingStatus).toHaveBeenCalledWith(
    "21",
    new Date("2026-03-02T11:00:00Z"),
  );
  expect(response.headers.get("cache-control")).toBe("private, no-store");
  expect(await response.json()).toEqual({
    ...empty,
    domain: "example.com",
    enabled: true,
    canTest: true,
  });
  mocks.getTrackingStatus.mockRejectedValueOnce(new Error("unavailable"));
  expect((await status(manage("GET"), ctx)).status).toBe(503);
});

it("saves only the count of disallowed fields, handles older trackers and reports processing errors", async () => {
  await collect(
    send({
      ...event,
      tracker: true,
      data: { plan: "pro", email: "private", phone: "secret" },
    }),
  );
  const [stored] = mocks.add.mock.calls[0];
  expect(stored).toMatchObject({
    tracker: true,
    excludedProperties: 2,
    customData: { plan: "pro" },
  });
  expect(JSON.stringify(stored)).not.toMatch(/private|secret|phone|email/);
  await collect(send(event));
  expect(mocks.add.mock.calls[1][0]).toMatchObject({
    tracker: false,
    excludedProperties: 0,
  });
  mocks.add.mockImplementationOnce(() => {
    throw new Error("sensitive row");
  });
  const failure = await collect(send(event));
  expect(failure.status).toBe(500);
  expect(await failure.text()).not.toContain("sensitive");
});

it("keeps test results site-scoped, masked and isolated from analytics", async () => {
  expect((await preview(send(test))).status).toBe(204);
  const [, [raw, website, token]] = mocks.query.mock.calls[0];
  expect([website, token]).toEqual(["21", testId]);
  expect(JSON.parse(raw)).toMatchObject({
    outcome: "accepted",
    name: "signup",
    path: "/orders/:id",
    hostname: "app.example.com",
    accepted: ["plan"],
    excluded: 2,
  });
  expect(raw).not.toMatch(/private|orders\/123|email|phone|192\.0\.2/);
  await preview(send(test, { "x-forwarded-for": "192.0.2.9" }));
  await preview(send(test, { "user-agent": "Crawler" }));
  await preview(send({ ...test, name: "" }));
  await preview(send({ ...test, url: "invalid" }));
  expect(
    mocks.query.mock.calls
      .slice(1)
      .map(([, [json]]) => JSON.parse(json).outcome),
  ).toEqual(["excluded-ip", "bot", "manual", "invalid-url"]);
  mocks.query.mockResolvedValueOnce({ rowCount: 0 });
  expect((await preview(send(test))).status).toBe(404);
  expect(mocks.add).not.toHaveBeenCalled();
  expect(mocks.linkVisitorIdentity).not.toHaveBeenCalled();
});

it("uses the current privacy rules for tests even if another replica changed them", async () => {
  await collect(send(event));
  mocks.find.mockResolvedValueOnce({
    docs: [{ ...site, allowedEventProperties: "", urlMasks: "/orders/:order" }],
  });
  await preview(send(test));
  const [, [raw]] = mocks.query.mock.calls[0];
  expect(JSON.parse(raw)).toMatchObject({
    path: "/orders/:order",
    accepted: [],
    excluded: 3,
  });
});

it("never processes invalid, misrouted or legacy test requests as live traffic", async () => {
  for (const fields of [
    { testId: "bad" },
    { userId: "private" },
    { data: { plan: "private" } },
    { name: "identify" },
    { keys: Array(33).fill("a") },
  ]) {
    expect((await preview(send({ ...test, ...fields }))).status).toBe(400);
  }
  expect(
    (await preview(send(test, { origin: "https://notexample.com" }))).status,
  ).toBe(403);
  expect((await collect(send(test))).status).toBe(400);
  expect((await collect(send({ ...event, test: true }))).status).toBe(400);
  expect(
    (await collect(send({ ...event, userId: "x", url: "/?a=1&tm_test=1" })))
      .status,
  ).toBe(204);
  expect(mocks.query).not.toHaveBeenCalled();
  expect(mocks.add).not.toHaveBeenCalled();
  expect(mocks.linkVisitorIdentity).not.toHaveBeenCalled();
});

it("requires owner access for every test operation and never permits demo tests", async () => {
  mocks.user.mockReturnValueOnce(null);
  expect((await status(manage("GET"), ctx)).status).toBe(401);
  mocks.find.mockImplementation(({ collection }) => ({
    docs:
      collection === "websites" ? [{ ...site, team: 9 }] : [{ role: "admin" }],
  }));
  mocks.getTrackingStatus.mockResolvedValue({});
  expect(await (await status(manage("GET"), ctx)).json()).toMatchObject({
    canTest: false,
  });
  expect((await POST(manage("POST"), ctx)).status).toBe(403);
  expect((await GET(manage("GET"), ctx)).status).toBe(403);
  expect((await DELETE(manage("DELETE"), ctx)).status).toBe(403);
  vi.stubEnv("DEMO_MODE", "true");
  expect((await POST(manage("POST"), ctx)).status).toBe(403);
  expect((await preview(send(test))).status).toBe(403);
  expect(mocks.query).not.toHaveBeenCalled();
});

it("starts a private test and binds read and stop to its owner, site and token", async () => {
  mocks.find.mockResolvedValueOnce({ docs: [{ ...site, isActive: false }] });
  expect((await POST(manage("POST"), ctx)).status).toBe(400);
  const crossSite = manage("POST");
  crossSite.headers.set("sec-fetch-site", "cross-site");
  expect((await POST(crossSite, ctx)).status).toBe(403);
  expect(mocks.query).not.toHaveBeenCalled();
  mocks.query.mockResolvedValueOnce({ rows: [{ expires_at: new Date() }] });
  const response = await POST(manage("POST"), ctx);
  expect(response.status).toBe(201);
  const { testId: token } = await response.json();
  expect(token).toMatch(/^[a-zA-Z0-9_-]{32}$/);
  expect((await GET(manage("GET", token), ctx)).status).toBe(404);
  expect((await DELETE(manage("DELETE", token), ctx)).status).toBe(204);
  for (const [, args] of mocks.query.mock.calls)
    expect(args).toEqual(["21", "7", token]);
});

it("only creates private test links to the site's own HTTP(S) pages", () => {
  expect(
    testLink("https://app.example.com/start?a=1", "example.com", testId),
  ).toBe(`https://app.example.com/start?a=1&tm_test=1#tm-test=${testId}`);
  expect(testLink("http://localhost:3000", "localhost", testId)).toBeTruthy();
  for (const target of [
    "https://notexample.com",
    "https://example.com@evil.com",
    "https://a@example.com",
    "https://example.com/#/checkout",
    "ftp://example.com",
    "javascript:void(0)",
  ]) {
    expect(testLink(target, "example.com", testId)).toBeNull();
  }
});
