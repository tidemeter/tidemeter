import type { DateRange, GoalMetrics, GoalResult } from "@tidemeter/analytics";
import { getPreviousPeriod, inferInterval } from "./utils/date";

export interface GoalPoint {
  index: number;
  from: string;
  to: string;
  previousFrom: string;
  previousTo: string;
  current: GoalMetrics;
  previous: GoalMetrics;
}

export function formatGoalRate(value: number) {
  return value > 0 && value < 0.01 ? "<0.01%" : `${value.toFixed(2)}%`;
}

const empty: GoalMetrics = {
  sessions: 0,
  convertedSessions: 0,
  completions: 0,
  conversionRate: null,
};

// Rolling presets include both endpoints. Keep the interior boundaries exact
// and include the final millisecond in the last interval.
export function goalBuckets(range: DateRange) {
  const hour = 3_600_000;
  const unit = { hour, day: 24 * hour, week: 168 * hour, month: 720 * hour }[
    inferInterval(range)
  ];
  const span = range.to.getTime() - range.from.getTime();
  const intervalMs = Math.max(unit, Math.ceil(span / 100));
  const count = Math.max(1, Math.ceil(span / intervalMs));

  function bounds(period: DateRange, index: number) {
    const start = period.from.getTime() + index * intervalMs;
    return {
      from: new Date(start),
      to: index === count - 1 ? period.to : new Date(start + intervalMs - 1),
    };
  }
  return { trend: { intervalMs, count }, bounds };
}

export function goalPoints(
  range: DateRange,
  current: GoalResult["trend"],
  previous: GoalResult["trend"],
): GoalPoint[] {
  const { trend, bounds } = goalBuckets(range);
  const prior = getPreviousPeriod(range);
  const series = (rows: GoalResult["trend"]) =>
    new Map(rows?.map(({ index, ...metrics }) => [index, metrics]));

  const now = series(current);
  const before = series(previous);
  return Array.from({ length: trend.count }, (_, index) => {
    const period = bounds(range, index);
    const comparison = bounds(prior, index);
    return {
      index,
      from: period.from.toISOString(),
      to: period.to.toISOString(),
      previousFrom: comparison.from.toISOString(),
      previousTo: comparison.to.toISOString(),
      current: now.get(index) ?? empty,
      previous: before.get(index) ?? empty,
    };
  });
}

interface SourceChange {
  source: string;
  current: number;
  previous: number;
  delta: number;
}

type Contributions = Pick<GoalResult, "contributions">;

// Compare the union before ranking. A source may disappear completely or
// fall outside the traffic table's top ten while driving the entire change.
export function rankSources(current: Contributions, previous: Contributions) {
  const sources = new Map<string, SourceChange>();
  const totals = { current: 0, previous: 0 };
  for (const [period, report] of [
    ["current", current],
    ["previous", previous],
  ] as const) {
    for (const { source, completions } of report.contributions ?? []) {
      totals[period] += completions;
      const row = sources.get(source) ?? {
        source,
        current: 0,
        previous: 0,
        delta: 0,
      };
      row[period] = completions;
      row.delta = row.current - row.previous;
      sources.set(source, row);
    }
  }

  const ranked = [...sources.values()].sort(
    (a, b) =>
      Math.abs(b.delta) - Math.abs(a.delta) ||
      b.current - a.current ||
      a.source.localeCompare(b.source),
  );
  const rows = ranked.slice(0, 10);
  return { ...totals, rows, remaining: ranked.length - rows.length };
}

export type SourceComparison = ReturnType<typeof rankSources>;
