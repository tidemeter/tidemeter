import type { FunnelResult, FunnelStepDefinition } from "./types";

/** Counts are cumulative. Each visitor who reaches a step also reached every prior step. */
export function buildFunnelResult(
  steps: FunnelStepDefinition[],
  counts: number[],
): FunnelResult {
  const totalVisitors = counts[0] ?? 0;
  const results = steps.map(({ name }, i) => {
    const visitors = counts[i];
    const previous = counts[i - 1] ?? 0;
    return {
      name,
      visitors,
      conversionRate: totalVisitors ? (visitors / totalVisitors) * 100 : 0,
      dropoffRate: previous ? ((previous - visitors) / previous) * 100 : 0,
    };
  });

  const last = results.at(-1);
  return {
    totalVisitors,
    convertedVisitors: last?.visitors ?? 0,
    overallConversionRate: last?.conversionRate ?? 0,
    steps: results,
  };
}
