import { renderToStaticMarkup } from "react-dom/server";
import { expect, it, vi } from "vitest";
import { WebsiteSettings } from "@/components/dashboard/website-settings";
import { TrackingChecks } from "@/components/dashboard/tracking-status";
import { TestResults } from "@/components/dashboard/tracking-test";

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
  expect(html).toContain("Tracking status");
  expect(html).toMatch(
    /<button[^>]*disabled[^>]*>Start private test<\/button>/,
  );
  expect(html).toMatch(/<fieldset[^>]*disabled/);
  expect(html).toMatch(/<input[^>]*id="delete-before"[^>]*disabled/);
  expect(html).toMatch(/<button[^>]*disabled[^>]*>Copy script<\/button>/);
  expect(html).toMatch(/<button[^>]*disabled[^>]*>Copy attribute<\/button>/);
});

it("distinguishes a new site, an old script and disabled collection", () => {
  const status = {
    enabled: true,
    canTest: false,
    domain: "example.com",
    lastHostname: null,
    lastTrackerAt: null,
    lastPageviewAt: null,
    customEvents: 0,
    excludedProperties: 0,
  };
  const empty = renderToStaticMarkup(<TrackingChecks status={status} />);
  expect(empty).toContain("Waiting for first pageview");
  expect(empty).toContain('href="#tracking-code"');
  const manual = renderToStaticMarkup(
    <TrackingChecks
      status={{
        ...status,
        lastTrackerAt: "2026-03-03T11:00:00Z",
        excludedProperties: 2,
      }}
    />,
  );
  expect(manual).toContain("tidemeter.track()");
  expect(manual).not.toContain("Install the snippet");
  expect(manual).toContain("2 excluded by privacy settings");
  expect(manual).toContain("Ask the website owner");
  const historical = renderToStaticMarkup(
    <TrackingChecks
      status={{
        ...status,
        enabled: false,
        lastPageviewAt: "2026-03-03T11:00:00Z",
        lastHostname: "old.test",
      }}
    />,
  );
  expect(historical).toContain("Collection disabled");
  expect(historical).toContain("Last host differs");
  expect(historical).toContain("No live script signal yet");
  expect(historical).not.toContain("Waiting for first pageview");
});

it("shows test-only detection, exclusions and allowlisted property names", () => {
  const base = { at: "2026-03-03T11:00:00Z", hostname: "app.example.com" };
  const html = renderToStaticMarkup(
    <TestResults
      events={[
        { ...base, outcome: "excluded-ip" },
        {
          ...base,
          outcome: "accepted",
          name: "signup",
          path: "/users/:id",
          accepted: ["plan"],
          excluded: 2,
        },
      ]}
    />,
  );
  expect(html).toContain("Script detected in test");
  expect(html).toContain("Excluded by an IP rule");
  expect(html).toContain("Allowed properties · plan");
  expect(html).toContain("2 excluded by privacy settings");
});
