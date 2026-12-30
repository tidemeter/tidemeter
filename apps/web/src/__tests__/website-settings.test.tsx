import { renderToStaticMarkup } from "react-dom/server";
import { expect, it, vi } from "vitest";
import { WebsiteSettings } from "@/components/dashboard/website-settings";

vi.mock("next/navigation", () => ({ useRouter: () => ({}) }));

it("previews owner settings with read-only examples in the public demo", () => {
  const html = renderToStaticMarkup(
    <WebsiteSettings publicId="samplePublicSite" isDemo isReadOnly />,
  );

  expect(html).toContain("Excluded query parameters");
  expect(html).toContain("/orders/:id");
  expect(html).toContain("Allowed event properties");
  expect(html).toContain("Excluded IP addresses");
  expect(html).toContain("Add my IP");
  expect(html).toContain("https://analytics.example.com/share/example");
  expect(html).toContain("Delete history");
  expect(html).toMatch(/<fieldset[^>]*disabled/);
  expect(html).toMatch(/<input[^>]*id="delete-before"[^>]*disabled/);
  expect(html).toMatch(/<button[^>]*disabled[^>]*>Copy script<\/button>/);
  expect(html).toMatch(/<button[^>]*disabled[^>]*>Copy attribute<\/button>/);
});
