import { NextRequest, NextResponse } from "next/server";
import { beforeEach, expect, it, vi } from "vitest";
import { GET as funnel } from "@/app/api/stats/[websiteId]/funnel/route";
import { GET as visitors } from "@/app/api/stats/[websiteId]/visitors/route";
import { reportHref, reportParams } from "@/components/analytics/use-report";
import { reportProps } from "@/lib/report";

const access = vi.hoisted(() => vi.fn());
const find = vi.hoisted(() => vi.fn());
const repo = vi.hoisted(() => ({
  getFunnelResult: vi.fn(),
  getVisitors: vi.fn(),
}));
vi.mock("@/lib/auth", () => ({ requireWebsiteAccess: access }));
vi.mock("@/lib/analytics", () => ({ getAnalyticsRepository: () => repo }));
vi.mock("@payload-config", () => ({ default: {} }));
vi.mock("payload", () => ({ getPayload: () => ({ find }) }));

const context = { params: Promise.resolve({ websiteId: "public-site" }) };
const site = { websiteId: "17", domain: "example.com" };
const steps = [
  {
    name: "Pricing",
    matchType: "url_path",
    matchOperator: "equals",
    matchValue: "/pricing",
  },
  {
    name: "Signup",
    matchType: "event_name",
    matchOperator: "equals",
    matchValue: "signup",
  },
];
const filters = [
  { property: "channel", operator: "eq" as const, value: "Email" },
];
const search = new URLSearchParams({
  from: "2026-01-01",
  to: "2026-01-31",
  label: "January",
  filters: JSON.stringify(filters),
  view: "goals",
  value: "signup",
  page: "3",
});

beforeEach(() => {
  vi.resetAllMocks();
  access.mockResolvedValue(site);
  find.mockResolvedValue({ docs: [{ id: 2, name: "Signup", steps }] });
  repo.getFunnelResult.mockResolvedValue({ steps: [] });
  repo.getVisitors.mockResolvedValue({ data: [] });
});

it("keeps dates, comparison and filters on same-site report links and clears a reset comparison", () => {
  const range = {
    label: "Custom",
    from: new Date("2026-03-01T00:00:00Z"),
    to: new Date("2026-03-31T23:59:59.999Z"),
    comparison: {
      from: new Date("2026-02-01T00:00:00Z"),
      to: new Date("2026-02-28T23:59:59.999Z"),
    },
  };
  const selected = reportParams(range, filters, new URLSearchParams(search));
  const link = reportHref("https://test/site/retention", selected);
  const params = new URL(link).searchParams;
  expect([...params.keys()].sort()).toEqual([
    "compareFrom",
    "compareTo",
    "filters",
    "from",
    "label",
    "to",
  ]);
  const props = reportProps(
    {
      website: {
        id: 17,
        publicId: "site",
        name: "Test",
        domain: "example.com",
        isActive: true,
        updatedAt: "2026-01-01",
      },
      publicId: "site",
      numericId: "17",
      canEdit: true,
    },
    Object.fromEntries(params),
    90,
  );
  expect(props.dateRange).toEqual(range);
  expect(props.filters).toEqual(filters);
  const reset = reportParams(
    { ...range, comparison: undefined },
    filters,
    params,
  );
  expect(reset.has("compareFrom")).toBe(false);
  expect(reset.has("compareTo")).toBe(false);
  expect(reset.get("filters")).toBe(JSON.stringify(filters));
});

it("carries only the report context from Goals into the funnel and drop-off list", async () => {
  const url = reportHref("https://test/funnels", search, { funnelId: "2" });
  const request = new NextRequest(url);
  expect(Object.fromEntries(request.nextUrl.searchParams)).toEqual({
    from: "2026-01-01",
    to: "2026-01-31",
    label: "January",
    filters: JSON.stringify(filters),
    funnelId: "2",
  });
  expect((await funnel(request, context)).status).toBe(200);
  const range = { from: new Date("2026-01-01"), to: new Date("2026-01-31") };
  expect(repo.getFunnelResult).toHaveBeenCalledWith({
    ...site,
    dateRange: range,
    filters,
    steps,
  });
  const list = new NextRequest(`${url}&step=1&outcome=dropped`);
  expect((await visitors(list, context)).status).toBe(200);
  expect(repo.getVisitors).toHaveBeenCalledWith("17", range, 1, 25, undefined, {
    domain: site.domain,
    filters,
    funnel: { steps, step: 1, outcome: "dropped" },
  });
});

it("checks access before loading a funnel and scopes definitions to the authorized site", async () => {
  const request = new NextRequest(
    "https://test/visitors?funnelId=2&step=1&outcome=reached",
  );
  access.mockResolvedValueOnce({
    error: new NextResponse(null, { status: 403 }),
  });
  expect((await visitors(request, context)).status).toBe(403);
  expect(find).not.toHaveBeenCalled();
  find.mockResolvedValue({ docs: [] });
  expect((await visitors(request, context)).status).toBe(400);
  expect((await funnel(request, context)).status).toBe(404);
  expect(find).toHaveBeenCalledWith(
    expect.objectContaining({
      where: { website: { equals: 17 }, id: { equals: 2 } },
    }),
  );
  expect(repo.getVisitors).not.toHaveBeenCalled();
  expect(repo.getFunnelResult).not.toHaveBeenCalled();
});

it("never falls back to all visitors for an invalid funnel selection", async () => {
  for (const query of [
    "step=1&outcome=reached",
    "funnelId=2",
    "funnelId=x&step=1&outcome=reached",
    "funnelId=2&step=0&outcome=reached",
    "funnelId=2&step=1&outcome=other",
    "funnelId=2&step=2&outcome=dropped",
    "funnelId=2&step=3&outcome=reached",
  ]) {
    const request = new NextRequest(`https://test/visitors?${query}`);
    expect((await visitors(request, context)).status).toBe(400);
  }
  expect(repo.getVisitors).not.toHaveBeenCalled();
});
