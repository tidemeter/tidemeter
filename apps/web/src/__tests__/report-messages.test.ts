import { assert, expect, it, vi } from "vitest";
import { weeklyMessage, goalMessage } from "@/lib/reports/messages";

const website = { id: 21, domain: "example.com", name: "Example" };
const signup = { type: "event", value: "signup" } as const;
const week = {
  from: new Date("2026-03-02T00:00:00.000Z"),
  to: new Date("2026-03-08T23:59:59.999Z"),
};

function reports() {
  return {
    getStats: vi
      .fn()
      .mockResolvedValueOnce({ visitors: 100, pageviews: 230 })
      .mockResolvedValueOnce({ visitors: 90, pageviews: 210 }),
    getGoalReport: vi.fn(),
    getBreakdown: vi.fn(),
  };
}

it("compares adjacent UTC weeks using the site's primary goal and each week's own top sources", async () => {
  const repo = reports();
  repo.getGoalReport
    .mockResolvedValueOnce({
      summary: { completions: 7, conversionRate: 4.5 },
      sources: [
        { value: "newsletter", sessions: 10, completions: 3 },
        { value: "Other", other: true, sessions: 80, completions: 4 },
      ],
    })
    .mockResolvedValueOnce({
      summary: { completions: 5, conversionRate: 3 },
      sources: [{ value: "search", sessions: 6, completions: 2 }],
    });

  const message = await weeklyMessage(
    repo,
    { ...website, primaryGoal: signup },
    week,
  );
  const query = { websiteId: "21", domain: website.domain };
  const previous = {
    from: new Date("2026-02-23T00:00:00.000Z"),
    to: new Date("2026-03-01T23:59:59.999Z"),
  };
  expect(repo.getGoalReport).toHaveBeenNthCalledWith(1, {
    ...query,
    dateRange: week,
    goal: signup,
  });
  expect(repo.getGoalReport).toHaveBeenNthCalledWith(2, {
    ...query,
    dateRange: previous,
    goal: signup,
  });
  expect(repo.getStats).toHaveBeenNthCalledWith(2, {
    ...query,
    dateRange: previous,
  });
  expect(repo.getBreakdown).not.toHaveBeenCalled();
  expect(message.subject).toContain(website.name);
  expect(message.text).toContain("2026-03-02 to 2026-03-08 UTC");
  expect(message.text).toContain("Visitors · 100 vs 90");
  expect(message.text).toContain("Pageviews · 230 vs 210");
  expect(message.text).toContain("Completions · 7 vs 5");
  expect(message.text).toContain("Same-session conversion · 4.50% vs 3.00%");
  expect(message.text).toContain("newsletter · 10 · 3");
  expect(message.text).toContain("search · 6 · 2");
  expect(message.text).not.toContain("Other");
});

it("distinguishes no eligible sessions from a goal with zero conversions", async () => {
  const repo = reports();
  repo.getGoalReport
    .mockResolvedValueOnce({
      summary: { completions: 0, conversionRate: null },
      sources: [],
    })
    .mockResolvedValueOnce({
      summary: { completions: 0, conversionRate: 0 },
      sources: [],
    });
  const { text } = await weeklyMessage(
    repo,
    { ...website, primaryGoal: signup },
    week,
  );
  expect(text).toContain("no eligible sessions vs 0.00%");
});

it("reports traffic and referrers without assuming a primary goal or exposing unsafe sources", async () => {
  const repo = reports();
  repo.getBreakdown
    .mockResolvedValueOnce({
      data: [
        { value: "example.org", visitors: 14 },
        { value: "https://unsafe.test/?secret=1", visitors: 8 },
      ],
    })
    .mockResolvedValueOnce({ data: [] });

  const { text } = await weeklyMessage(repo, website, week);
  expect(repo.getGoalReport).not.toHaveBeenCalled();
  expect(text).toContain("example.org · 14");
  expect(text).toContain("No results");
  expect(text).not.toContain("unsafe.test");
  expect(text).not.toContain("Completions");
});

it("groups matched goals with counts and a UTC interval, keeping labels on one line", async () => {
  const message = await goalMessage(
    { countGoalCompletions: async () => [2, 1] },
    { ...website, name: "Example\r\nBcc: another" },
    { from: week.from, to: new Date("2026-03-02T00:04:59.999Z") },
    [signup, { type: "page", value: "/thanks\nextra" }],
  );
  assert(message);
  expect(message.subject).not.toMatch(/[\r\n]/);
  expect(message.text).toContain(
    "2026-03-02 00:00:00 to 2026-03-02 00:04:59 UTC",
  );
  expect(message.text).toContain("Event “signup” · 2");
  expect(message.text).toContain("Page “/thanks extra” · 1");
});
