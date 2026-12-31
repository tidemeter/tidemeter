import { renderToStaticMarkup } from "react-dom/server";
import { expect, it } from "vitest";
import { SourceInsight } from "@/components/analytics/goal-investigation";
import { goalBuckets, goalPoints, rankSources } from "@/lib/goal-trends";

const day = 86_400_000;
const start = Date.parse("2026-03-08T00:00:00Z");
const range = { from: new Date(start), to: new Date(start + 7 * day - 1) };
const metrics = {
  sessions: 2,
  convertedSessions: 1,
  completions: 3,
  conversionRate: 50,
};

it("aligns sparse periods by elapsed interval and keeps gaps distinct from zero conversion", () => {
  const points = goalPoints(
    goalBuckets(range),
    [
      { ...metrics, index: 6 },
      {
        ...metrics,
        index: 0,
        convertedSessions: 0,
        completions: 0,
        conversionRate: 0,
      },
    ],
    [{ ...metrics, index: 1 }],
  );
  expect(points).toHaveLength(7);
  expect(points[0].current.conversionRate).toBe(0);
  expect(points[0].previous?.conversionRate).toBeNull();
  expect(points[1].previous).toEqual(metrics);
  expect(points[1].current).toMatchObject({
    sessions: 0,
    completions: 0,
    conversionRate: null,
  });
  expect(points[6]).toMatchObject({
    from: "2026-03-14T00:00:00.000Z",
    to: range.to.toISOString(),
    previousFrom: "2026-03-07T00:00:00.000Z",
    previousTo: "2026-03-07T23:59:59.999Z",
    current: metrics,
  });
});

it("aligns independent dates without extending a short comparison or merging the tail of a long one", () => {
  const from = new Date("2026-01-01T00:00:00Z");
  const short = { from, to: new Date("2026-01-02T23:59:59.999Z") };
  const points = goalPoints(
    goalBuckets(range, short),
    [],
    [{ index: 1, ...metrics }],
  );
  expect(points).toHaveLength(7);
  expect(points[1].previous).toEqual(metrics);
  expect(points[1].previousTo).toBe(short.to.toISOString());
  expect(points[2]).toMatchObject({
    previousFrom: null,
    previousTo: null,
    previous: null,
  });

  const reversed = goalPoints(
    goalBuckets(short, range),
    [],
    [{ index: 6, ...metrics }],
  );
  expect(reversed).toHaveLength(2);
  expect(reversed[1].previousTo).toBe("2026-03-09T23:59:59.999Z");
  expect(reversed[1].previous?.completions).toBe(0);
});

it("includes the exact end of a rolling range without a spurious last point", () => {
  for (const days of [1, 7, 30, 365, 10000]) {
    const to = new Date(start + days * day);
    const points = goalPoints(goalBuckets({ ...range, to }), [], []);
    expect(points.length).toBeLessThanOrEqual(100);
    if (days === 7) {
      expect(points).toHaveLength(7);
      expect(points[1].from).toBe("2026-03-09T00:00:00.000Z");
      expect(points[6].from).toBe("2026-03-14T00:00:00.000Z");
    }
    expect(points.at(-1)?.to).toBe(to.toISOString());
    expect(points.at(-1)?.previousTo).toBe(new Date(start - 1).toISOString());
    for (let i = 1; i < points.length; i++) {
      expect(Date.parse(points[i].from)).toBe(Date.parse(points[i - 1].to) + 1);
    }
  }
});

it("names the sole source of a change and avoids overstating offsetting movements", () => {
  function totals(newsletter: number, search: number) {
    return {
      contributions: [
        { source: "Newsletter", completions: newsletter },
        { source: "Search", completions: search },
      ],
    };
  }
  const previous = totals(40, 40);
  const changes = rankSources(totals(8, 40), previous);
  const insight = renderToStaticMarkup(<SourceInsight changes={changes} />);
  expect(insight).toContain("Newsletter");
  expect(insight).toContain("entire drop of 32 completions");
  const mixed = rankSources(totals(8, 72), previous);
  const balanced = renderToStaticMarkup(<SourceInsight changes={mixed} />);
  expect(balanced).not.toContain("entire");
  expect(mixed.rows.map((row) => row.delta)).toEqual([32, -32]);
  expect(
    renderToStaticMarkup(
      <SourceInsight changes={rankSources(previous, previous)} />,
    ),
  ).toBe("");
});
