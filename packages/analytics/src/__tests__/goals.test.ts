import { expect, it } from "vitest";
import { buildGoalResult, type GoalRow } from "../goals";

it("distinguishes no eligible sessions from a zero conversion rate", () => {
  expect(buildGoalResult([])).toEqual({
    summary: {
      sessions: 0,
      convertedSessions: 0,
      completions: 0,
      conversionRate: null,
    },
    sources: [],
    channels: [],
    campaigns: [],
    entryPages: [],
  });
});

it("uses the full eligible population for the total and the remainder for Other", () => {
  const top: GoalRow[] = Array.from({ length: 10 }, (_, i) => ({
    dimension: "sources",
    value: String(i),
    sessions: "9",
    converted: "1",
    completions: "3",
  }));
  const total = { sessions: "100", converted: "12", completions: "36" };
  const report = buildGoalResult([
    ...top,
    { dimension: "summary", value: "", ...total },
    { dimension: "campaigns", value: "No campaign", ...total },
    { dimension: "channels", value: "Social", ...total },
    { dimension: "entryPages", value: "/", ...total },
  ]);
  expect(report.summary).toEqual({
    sessions: 100,
    convertedSessions: 12,
    completions: 36,
    conversionRate: 12,
  });
  expect(report.sources).toHaveLength(11);
  expect(report.sources.at(-1)).toEqual({
    value: "Other",
    other: true,
    sessions: 10,
    convertedSessions: 2,
    completions: 6,
    conversionRate: 20,
  });
  expect(report.campaigns).toEqual([
    { value: "No campaign", ...report.summary },
  ]);
  expect(report.entryPages).toEqual([{ value: "/", ...report.summary }]);
  expect(report.channels).toEqual([{ value: "Social", ...report.summary }]);
});
