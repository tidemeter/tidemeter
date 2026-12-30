import type {
  DateRange,
  FunnelResult,
  FunnelStepDefinition,
  VisitorSegment,
  VisitorSession,
} from "./types";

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

/** Check if an event matches a funnel step definition */
export function matchesStep(
  step: FunnelStepDefinition,
  event: { eventName: string; urlPath: string },
): boolean {
  if (step.matchType === "url_path" && event.eventName !== "pageview") {
    return false;
  }
  const field =
    step.matchType === "event_name" ? event.eventName : event.urlPath;
  switch (step.matchOperator) {
    case "contains":
      return field.includes(step.matchValue);
    case "starts_with":
      return field.startsWith(step.matchValue);
    default:
      return field === step.matchValue;
  }
}

// A daily visitor has at most 48 half-hour visits. Walk them oldest first
// so later visits cannot obscure where the selected step was first reached.
export function selectFunnelVisit(
  visits: VisitorSession[],
  range: DateRange,
  { steps, step, outcome }: NonNullable<VisitorSegment["funnel"]>,
): VisitorSession[] {
  let level = 0;
  let reached: VisitorSession | undefined;
  for (const visit of [...visits].reverse()) {
    for (const event of visit.steps) {
      const time = new Date(event.timestamp);
      if (time < range.from || time > range.to) continue;
      if (!steps[level] || !matchesStep(steps[level], event)) continue;
      level++;
      if (level === step) {
        if (outcome === "reached") return [visit];
        reached = visit;
      } else if (level > step) {
        return [];
      }
    }
  }
  return reached ? [reached] : [];
}
