import type { DateRange, GoalMetrics, GoalResult } from "@tidemeter/analytics";
import { getPreviousPeriod, inferInterval, rangeSpan } from "./utils/date";

export interface GoalPoint {
  index: number;
  from: string;
  to: string;
  previousFrom: string | null;
  previousTo: string | null;
  current: GoalMetrics;
  previous: GoalMetrics | null;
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
export function goalBuckets(
  range: DateRange,
  comparison = getPreviousPeriod(range),
) {
  const hour = 3_600_000;
  const unit = { hour, day: 24 * hour, week: 168 * hour, month: 720 * hour }[
    inferInterval(range, comparison)
  ];
  const span = Math.max(rangeSpan(range), rangeSpan(comparison));
  const intervalMs = Math.max(unit, Math.ceil(span / 100));

  // The periods share a scale, but each ends on its own selected date.
  function buckets(period: DateRange) {
    const count = Math.max(1, Math.ceil(rangeSpan(period) / intervalMs));
    return {
      dateRange: period,
      trend: { intervalMs, count },
      bounds(index: number) {
        const start = period.from.getTime() + index * intervalMs;
        return {
          from: new Date(start),
          to:
            index === count - 1 ? period.to : new Date(start + intervalMs - 1),
        };
      },
    };
  }
  return { current: buckets(range), previous: buckets(comparison) };
}

export type GoalBuckets = ReturnType<typeof goalBuckets>;

export function goalPoints(
  buckets: GoalBuckets,
  current: GoalResult["trend"],
  previous: GoalResult["trend"],
): GoalPoint[] {
  const series = (rows: GoalResult["trend"]) =>
    new Map(rows?.map(({ index, ...metrics }) => [index, metrics]));

  const now = series(current);
  const before = series(previous);
  return Array.from({ length: buckets.current.trend.count }, (_, index) => {
    const period = buckets.current.bounds(index);
    const comparison =
      index < buckets.previous.trend.count
        ? buckets.previous.bounds(index)
        : null;
    return {
      index,
      from: period.from.toISOString(),
      to: period.to.toISOString(),
      previousFrom: comparison?.from.toISOString() ?? null,
      previousTo: comparison?.to.toISOString() ?? null,
      current: now.get(index) ?? empty,
      previous: comparison ? (before.get(index) ?? empty) : null,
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
export function rankSources(
  current: Contributions,
  previous: Contributions | null,
) {
  const sources = new Map<string, SourceChange>();
  const totals = { current: 0, previous: 0 };
  for (const [period, report] of [
    ["current", current],
    ["previous", previous],
  ] as const) {
    for (const { source, completions } of report?.contributions ?? []) {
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
  const remaining = ranked.length - rows.length;
  // An unmatched interval has no baseline. Never report a gain from zero.
  if (!previous) {
    return {
      current: totals.current,
      previous: null,
      remaining,
      rows: rows.map(({ source, current }) => ({
        source,
        current,
        previous: null,
        delta: null,
      })),
    };
  }
  return { ...totals, rows, remaining };
}

export type SourceComparison = ReturnType<typeof rankSources>;
