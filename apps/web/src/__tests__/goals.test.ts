import { NextRequest, NextResponse } from "next/server";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { GET as getBreakdown } from "@/app/api/stats/[websiteId]/breakdown/route";
import { GET } from "@/app/api/stats/[websiteId]/goals/route";
import { GET as getShared } from "@/app/api/share/[shareId]/route";

const repo = vi.hoisted(() => ({
  getGoalReport: vi.fn(),
  getGoalSessions: vi.fn(),
  getGoalProperties: vi.fn(),
  getBreakdown: vi.fn(),
  getGoalOptions: vi.fn(),
  getStats: vi.fn(),
}));
const access = vi.hoisted(() => vi.fn());
const findByID = vi.hoisted(() => vi.fn());
const site = {
  id: 21,
  domain: "example.com",
  name: "Example",
  primaryGoal: { type: "event", value: "signup" },
};

vi.mock("@/lib/auth", () => ({ requireWebsiteAccess: access }));
vi.mock("@/lib/analytics", () => ({ getAnalyticsRepository: () => repo }));
vi.mock("@payload-config", () => ({ default: {} }));
vi.mock("payload", () => ({
  getPayload: () => ({ findByID, find: () => ({ docs: [site] }) }),
}));

function request(query: string) {
  return GET(
    new NextRequest(`https://test/api/stats/public-id/goals?${query}`),
    {
      params: Promise.resolve({ websiteId: "public-id" }),
    },
  );
}

beforeEach(() => {
  vi.resetAllMocks();
  vi.stubEnv("DEMO_MODE", "false");
  findByID.mockResolvedValue({ allowedEventProperties: "" });
  access.mockResolvedValue({
    websiteId: "21",
    domain: site.domain,
    canEdit: false,
  });
});

afterEach(() => {
  vi.unstubAllEnvs();
});

it("checks site access before revealing even the list of events", async () => {
  access.mockResolvedValue({ error: new NextResponse(null, { status: 403 }) });
  expect((await request("")).status).toBe(403);
  expect(access).toHaveBeenCalledWith("public-id");
  expect(repo.getGoalOptions).not.toHaveBeenCalled();
  expect((await request("type=event&value=signup")).status).toBe(403);
  expect(findByID).not.toHaveBeenCalled();
  expect(repo.getGoalProperties).not.toHaveBeenCalled();
});

it("only suggests recorded events and paths that are valid goals", async () => {
  repo.getGoalOptions.mockResolvedValue({
    events: ["signup", " "],
    pages: ["/welcome", "//invalid"],
  });
  const response = await request("");
  expect(await response.json()).toEqual({
    events: ["signup"],
    pages: ["/welcome"],
  });
  expect(repo.getGoalOptions).toHaveBeenCalledWith(
    expect.objectContaining({ websiteId: "21" }),
  );
  expect(repo.getGoalReport).not.toHaveBeenCalled();
});

it("compares adjacent inclusive ranges with the same goal, site and filters", async () => {
  const filters = [
    { property: "utm_campaign", operator: "eq", value: "launch" },
  ];
  const query = new URLSearchParams({
    ...site.primaryGoal,
    from: "2026-03-02T00:00:00Z",
    to: "2026-03-02T23:59:59.999Z",
    filters: JSON.stringify(filters),
  });
  const current = { summary: { sessions: 10 } };
  const previous = { summary: { sessions: 7 } };
  repo.getGoalReport
    .mockResolvedValueOnce(current)
    .mockResolvedValueOnce(previous);
  const response = await request(query.toString());
  const result = await response.json();
  expect(result).toMatchObject({
    current: { ...current, properties: [] },
    previous: { ...previous, properties: [] },
  });
  expect(result.points).toHaveLength(24);
  expect(result.points[0]).toMatchObject({
    from: "2026-03-02T00:00:00.000Z",
    previousFrom: "2026-03-01T00:00:00.000Z",
    current: { sessions: 0, conversionRate: null },
  });
  expect(response.headers.get("cache-control")).toContain("private");
  const common = {
    websiteId: "21",
    domain: site.domain,
    goal: site.primaryGoal,
    filters,
    trend: { intervalMs: 3_600_000, count: 24 },
  };
  expect(repo.getGoalReport).toHaveBeenNthCalledWith(1, {
    ...common,
    dateRange: {
      from: new Date("2026-03-02T00:00:00Z"),
      to: new Date("2026-03-02T23:59:59.999Z"),
    },
  });
  expect(repo.getGoalReport).toHaveBeenNthCalledWith(2, {
    ...common,
    dateRange: {
      from: new Date("2026-03-01T00:00:00Z"),
      to: new Date("2026-03-01T23:59:59.999Z"),
    },
  });
});

it("applies the site's current property allowlist to both periods and ignores client keys", async () => {
  vi.stubEnv("ALLOWED_EVENT_PROPERTIES", "serverOnly");
  findByID.mockResolvedValue({ allowedEventProperties: "plan, trial" });
  const properties = [
    { name: "plan", total: 1, values: [{ value: "pro", completions: 1 }] },
  ];
  repo.getGoalProperties
    .mockResolvedValueOnce(properties)
    .mockResolvedValueOnce([]);
  repo.getGoalReport.mockResolvedValue({ channels: [] });
  const filters = [{ property: "channel", operator: "eq", value: "Email" }];
  const query = new URLSearchParams({
    ...site.primaryGoal,
    property: "private",
    filters: JSON.stringify(filters),
  });
  const response = await request(query.toString());
  expect(await response.json()).toMatchObject({
    current: { channels: [], properties },
    previous: { channels: [], properties: [] },
  });
  expect(findByID).toHaveBeenCalledWith(
    expect.objectContaining({
      id: "21",
      select: { allowedEventProperties: true },
      showHiddenFields: true,
    }),
  );
  expect(repo.getGoalProperties).toHaveBeenCalledTimes(2);
  for (const [index, [query]] of repo.getGoalReport.mock.calls.entries()) {
    const { trend, ...period } = query;
    expect(trend.intervalMs).toBeGreaterThan(0);
    expect(period.filters).toEqual(filters);
    expect(repo.getGoalProperties).toHaveBeenNthCalledWith(index + 1, period, [
      "plan",
      "trial",
    ]);
  }
});

it("inherits server keys only for an unset site list and skips page goals", async () => {
  vi.stubEnv("ALLOWED_EVENT_PROPERTIES", "plan");
  repo.getGoalReport.mockResolvedValue({ channels: [] });
  await request("type=page&value=%2Fwelcome");
  expect(findByID).not.toHaveBeenCalled();
  await request("type=event&value=signup");
  expect(repo.getGoalProperties).not.toHaveBeenCalled();

  findByID.mockResolvedValue({ allowedEventProperties: null });
  repo.getGoalProperties.mockResolvedValue([]);
  await request("type=event&value=signup");
  expect(repo.getGoalProperties).toHaveBeenCalledWith(expect.anything(), [
    "plan",
  ]);
});

it.each(["channel", "hostname"])(
  "keeps the %s breakdown on the authorized dashboard",
  async (property) => {
    const filters = [
      { property: "utm_content", operator: "eq", value: "video" },
    ];
    const search = new URLSearchParams({
      property,
      filters: JSON.stringify(filters),
    });
    repo.getBreakdown.mockResolvedValue({ data: [] });
    const response = await getBreakdown(
      new NextRequest(`https://test/api/stats/public-id/breakdown?${search}`),
      { params: Promise.resolve({ websiteId: "public-id" }) },
    );
    expect(response.status).toBe(200);
    expect(repo.getBreakdown).toHaveBeenCalledWith(
      expect.objectContaining({
        websiteId: "21",
        domain: site.domain,
        filters,
      }),
      property,
      10,
    );
    const shared = await getShared(
      new NextRequest(
        `https://test/api/share/link?type=breakdown&property=${property}`,
      ),
      { params: Promise.resolve({ shareId: "link" }) },
    );
    expect(shared.status).toBe(400);
    expect(repo.getBreakdown).toHaveBeenCalledOnce();
  },
);

it("rejects incomplete or invalid goal and date parameters", async () => {
  for (const query of [
    "type=event",
    "value=signup",
    "type=page&value=bad",
    "type=event&value=identify",
    "from=2026-01-01",
    "from=&to=",
    "from=invalid&to=2026-01-01",
    "from=2025-02-29&to=2025-03-01",
    "from=2026-02-01&to=2026-01-01",
    "compareFrom=2025-01-01",
    "compareTo=2025-01-01",
    "compareFrom=2025-02-29&compareTo=2025-03-01",
    "compareFrom=2025-03-02&compareTo=2025-03-01",
    "compareFrom=&compareTo=",
  ]) {
    expect((await request(query)).status).toBe(400);
  }
  expect(repo.getGoalReport).not.toHaveBeenCalled();
  expect(repo.getGoalOptions).not.toHaveBeenCalled();
});

it("keeps the primary goal and reports off public share links", async () => {
  const ctx = { params: Promise.resolve({ shareId: "public-share" }) };
  const url = "https://test/api/share/public-share";
  repo.getStats.mockResolvedValue({ sessions: 10 });
  const summary = await getShared(new NextRequest(url), ctx);
  expect(await summary.json()).toEqual({
    website: { name: site.name, domain: site.domain },
    stats: { sessions: 10 },
  });
  const goals = await getShared(new NextRequest(url + "?type=goals"), ctx);
  expect(goals.status).toBe(400);
  expect(repo.getGoalReport).not.toHaveBeenCalled();
});

const investigation = new URLSearchParams({
  ...site.primaryGoal,
  from: "2026-03-02T00:00:00Z",
  to: "2026-03-02T23:59:59.999Z",
  filters: JSON.stringify([
    { property: "country", operator: "eq", value: "US" },
  ]),
});

it("uses the chosen comparison for goal totals, properties and session drilldowns", async () => {
  const search = new URLSearchParams(investigation);
  search.set("compareFrom", "2026-04-04T00:00:00.000Z");
  search.set("compareTo", "2026-04-04T23:59:59.999Z");
  const comparison = {
    from: new Date("2026-04-04T00:00:00Z"),
    to: new Date("2026-04-04T23:59:59.999Z"),
  };
  findByID.mockResolvedValue({ allowedEventProperties: "plan" });
  repo.getGoalReport.mockResolvedValue({ contributions: [], trend: [] });
  repo.getGoalProperties.mockResolvedValue([]);
  const result = await (await request(search.toString())).json();
  expect(result.points[0].previousFrom).toBe(comparison.from.toISOString());
  const expected = expect.objectContaining({
    dateRange: comparison,
    filters: [{ property: "country", operator: "eq", value: "US" }],
  });
  expect(repo.getGoalReport).toHaveBeenNthCalledWith(2, expected);
  expect(repo.getGoalProperties).toHaveBeenNthCalledWith(2, expected, ["plan"]);
  repo.getGoalSessions.mockResolvedValue([]);
  await request(search + "&sessions=previous&point=1&source=Search");
  expect(repo.getGoalSessions).toHaveBeenCalledWith(
    expect.objectContaining({
      dateRange: comparison,
      firstViewRange: {
        from: new Date("2026-04-04T01:00:00Z"),
        to: new Date("2026-04-04T01:59:59.999Z"),
      },
    }),
    "Search",
  );
});

it("does not claim a gain or fetch visits beyond a shorter comparison", async () => {
  const search = new URLSearchParams(investigation);
  search.set("compareFrom", "2026-01-01T00:00:00Z");
  search.set("compareTo", "2026-01-01T00:59:59.999Z");
  repo.getGoalReport.mockResolvedValue({
    contributions: [{ source: "Search", completions: 7 }],
  });
  const result = await (await request(search + "&point=1")).json();
  expect(result).toMatchObject({
    current: 7,
    previous: null,
    rows: [{ source: "Search", current: 7, previous: null, delta: null }],
  });
  expect(repo.getGoalReport).toHaveBeenCalledOnce();
  const sessions = await request(search + "&point=1&sessions=previous");
  expect(await sessions.json()).toEqual({ sessions: [] });
  expect(repo.getGoalSessions).not.toHaveBeenCalled();
});

it("ranks sources from the full comparison and keeps internal aggregates private", async () => {
  const sources = Array.from({ length: 12 }, (_, index) => ({
    source: "stable-" + index,
    completions: 100,
  }));
  repo.getGoalReport
    .mockResolvedValueOnce({ contributions: sources, trend: [] })
    .mockResolvedValueOnce({
      contributions: [...sources, { source: "newsletter", completions: 32 }],
      trend: [],
    });
  const result = await (await request(investigation.toString())).json();
  expect(result.changes).toMatchObject({
    previous: 1232,
    current: 1200,
    remaining: 3,
  });
  expect(result.changes.rows).toHaveLength(10);
  expect(result.changes.rows[0]).toEqual({
    source: "newsletter",
    current: 0,
    previous: 32,
    delta: -32,
  });
  expect(result.current).not.toHaveProperty("contributions");
  expect(result.previous).not.toHaveProperty("trend");
  expect(repo.getGoalSessions).not.toHaveBeenCalled();
});

it("explains a selected interval by comparing the same hours in each period", async () => {
  const report = (completions: number) => ({
    contributions: [
      { source: "Search", completions: 40 },
      { source: "Newsletter", completions },
    ],
  });
  repo.getGoalReport
    .mockResolvedValueOnce(report(8))
    .mockResolvedValueOnce(report(40));
  const result = await request(investigation + "&point=5");
  expect(await result.json()).toEqual({
    previous: 80,
    current: 48,
    remaining: 0,
    rows: [
      { source: "Newsletter", previous: 40, current: 8, delta: -32 },
      { source: "Search", previous: 40, current: 40, delta: 0 },
    ],
  });
  for (const [index, [query]] of repo.getGoalReport.mock.calls.entries()) {
    const day = index === 0 ? "02" : "01";
    expect(query.dateRange.to).toEqual(
      new Date(`2026-03-${day}T23:59:59.999Z`),
    );
    expect(query.firstViewRange).toEqual({
      from: new Date(`2026-03-${day}T05:00:00Z`),
      to: new Date(`2026-03-${day}T05:59:59.999Z`),
    });
  }
  expect(findByID).not.toHaveBeenCalled();
});

it("scopes the visit drilldown to the authorized site, source, filters and full previous period", async () => {
  repo.getGoalSessions.mockResolvedValue([{ sessionId: "chosen" }]);
  const response = await request(
    investigation + "&point=0&sessions=previous&source=News%26more",
  );
  expect(await response.json()).toEqual({
    sessions: [{ sessionId: "chosen" }],
  });
  expect(response.headers.get("cache-control")).toBe("private, no-store");
  expect(repo.getGoalSessions).toHaveBeenCalledWith(
    {
      websiteId: "21",
      domain: site.domain,
      goal: site.primaryGoal,
      filters: [{ property: "country", operator: "eq", value: "US" }],
      dateRange: {
        from: new Date("2026-03-01T00:00:00Z"),
        to: new Date("2026-03-01T23:59:59.999Z"),
      },
      firstViewRange: {
        from: new Date("2026-03-01T00:00:00Z"),
        to: new Date("2026-03-01T00:59:59.999Z"),
      },
    },
    "News&more",
  );
  expect(repo.getGoalReport).not.toHaveBeenCalled();
});

it("protects drilldowns and rejects out-of-range or ambiguous selections", async () => {
  for (const param of [
    "point=-1",
    "point=24",
    "point=1.5",
    "point=",
    "sessions=other",
    "source=x",
    "sessions=current&source=%00",
  ]) {
    expect((await request(investigation + "&" + param)).status).toBe(400);
  }
  expect((await request("sessions=current")).status).toBe(400);
  access.mockResolvedValue({ error: new NextResponse(null, { status: 403 }) });
  expect((await request(investigation + "&sessions=previous")).status).toBe(
    403,
  );
  expect(repo.getGoalSessions).not.toHaveBeenCalled();
  expect(repo.getGoalReport).not.toHaveBeenCalled();
});
