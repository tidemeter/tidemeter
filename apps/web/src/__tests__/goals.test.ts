import { NextRequest, NextResponse } from "next/server";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { GET as getBreakdown } from "@/app/api/stats/[websiteId]/breakdown/route";
import { GET } from "@/app/api/stats/[websiteId]/goals/route";
import { GET as getShared } from "@/app/api/share/[shareId]/route";

const repo = vi.hoisted(() => ({
  getGoalReport: vi.fn(),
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
  expect(await response.json()).toEqual({
    current: { ...current, properties: [] },
    previous: { ...previous, properties: [] },
  });
  expect(response.headers.get("cache-control")).toContain("private");
  const common = {
    websiteId: "21",
    domain: site.domain,
    goal: site.primaryGoal,
    filters,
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
  expect(await response.json()).toEqual({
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
  for (const [index, [period]] of repo.getGoalReport.mock.calls.entries()) {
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
    "from=2026-02-01&to=2026-01-01",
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
