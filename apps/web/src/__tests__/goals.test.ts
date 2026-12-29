import { NextRequest, NextResponse } from "next/server";
import { beforeEach, expect, it, vi } from "vitest";
import { GET } from "@/app/api/stats/[websiteId]/goals/route";
import { GET as getShared } from "@/app/api/share/[shareId]/route";

const repo = vi.hoisted(() => ({
  getGoalReport: vi.fn(),
  getGoalOptions: vi.fn(),
  getStats: vi.fn(),
}));
const access = vi.hoisted(() => vi.fn());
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
  getPayload: () => ({ find: () => ({ docs: [site] }) }),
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
  access.mockResolvedValue({
    websiteId: "21",
    domain: site.domain,
    canEdit: false,
  });
});

it("checks site access before revealing even the list of events", async () => {
  access.mockResolvedValue({ error: new NextResponse(null, { status: 403 }) });
  expect((await request("")).status).toBe(403);
  expect(access).toHaveBeenCalledWith("public-id");
  expect(repo.getGoalOptions).not.toHaveBeenCalled();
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
  expect(await response.json()).toEqual({ current, previous });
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
