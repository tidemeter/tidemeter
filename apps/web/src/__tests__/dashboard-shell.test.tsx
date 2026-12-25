import { usePathname } from "next/navigation";
import { renderToStaticMarkup } from "react-dom/server";
import { expect, it, vi } from "vitest";
import { DashboardShell } from "@/components/dashboard/shell";

vi.mock("next/navigation", () => ({
  usePathname: vi.fn(),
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
