import { usePathname } from "next/navigation";
import { renderToStaticMarkup } from "react-dom/server";
import { expect, it, vi } from "vitest";
import { FunnelSelection } from "@/components/analytics/funnel-selection";
import { DashboardShell } from "@/components/dashboard/shell";

const search = new URLSearchParams("from=2026-01-01&to=2026-01-31&filters=[]");
vi.mock("next/navigation", () => ({
  usePathname: vi.fn(),
  useSearchParams: () =>
    new URLSearchParams(
      `${search}&funnelId=7&step=1&outcome=reached&search=abc&pageSize=10&page=2`,
    ),
  useRouter: () => ({}),
}));

function renderDashboard(pathname: string) {
  vi.mocked(usePathname).mockReturnValue(pathname);
  return renderToStaticMarkup(
    <DashboardShell user={null}>{null}</DashboardShell>,
  );
}

it("links to the selected website's settings separately from account settings", () => {
  const html = renderDashboard("/Site_A-123456789/funnels");
  expect(html).toContain('href="/Site_A-123456789/settings"');
  expect(html).toContain('href="/settings"');
});

it("shows only account settings when no website is selected", () => {
  const html = renderDashboard("/");
  expect(html).not.toContain("Website Settings");
  expect(html).toContain('href="/settings"');
});

it("keeps dates and filters but drops view-specific parameters in report links", () => {
  const html = renderDashboard("/Site_A-123456789/visitors");
  for (const view of ["funnels", "visitors", "retention"]) {
    expect(html).toContain(
      `href="/Site_A-123456789/${view}?from=2026-01-01&amp;to=2026-01-31&amp;filters=%5B%5D"`,
    );
  }
});

it("clears the funnel and resets pagination without losing the visitor search", () => {
  vi.mocked(usePathname).mockReturnValue("/site/visitors");
  const html = renderToStaticMarkup(
    <FunnelSelection
      websiteId="site"
      funnel={{
        step: 1,
        outcome: "reached",
        steps: [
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
        ],
      }}
    />,
  );
  expect(html).toContain(
    'href="/site/visitors?from=2026-01-01&amp;to=2026-01-31&amp;filters=%5B%5D&amp;search=abc&amp;pageSize=10"',
  );
  expect(html).toContain(
    'href="/site/funnels?from=2026-01-01&amp;to=2026-01-31&amp;filters=%5B%5D&amp;funnelId=7"',
  );
});
