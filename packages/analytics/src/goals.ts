import type { GoalMetrics, GoalOptions, GoalResult } from "./types";

export type GoalOptionRow = { kind: keyof GoalOptions; value: string };

export function buildGoalOptions(rows: GoalOptionRow[]): GoalOptions {
  const options: GoalOptions = { events: [], pages: [] };
  for (const { kind, value } of rows) options[kind].push(value);
  return options;
}

export type GoalRow = {
  dimension: keyof GoalResult;
  value: string;
  sessions: number | string;
  converted: number | string;
  completions: number | string;
};

function metrics(
  sessions: number,
  convertedSessions: number,
  completions: number,
): GoalMetrics {
  return {
    sessions,
    convertedSessions,
    completions,
    conversionRate: sessions ? (convertedSessions / sessions) * 100 : null,
  };
}

// The four display breakdowns are capped at ten rows. Trends and source
// contributions must include every conversion, including long-tail sources.
export function buildGoalResult(rows: GoalRow[]): GoalResult {
  const result: GoalResult = {
    summary: metrics(0, 0, 0),
    sources: [],
    channels: [],
    campaigns: [],
    entryPages: [],
  };
  for (const row of rows) {
    const counts = metrics(
      Number(row.sessions),
      Number(row.converted),
      Number(row.completions),
    );
    if (row.dimension === "summary") {
      result.summary = counts;
    } else if (row.dimension === "trend") {
      result.trend ??= [];
      result.trend.push({ index: Number(row.value), ...counts });
    } else if (row.dimension === "contributions") {
      result.contributions ??= [];
      result.contributions.push({
        source: row.value,
        completions: counts.completions,
      });
    } else {
      result[row.dimension].push({ value: row.value, ...counts });
    }
  }

  for (const breakdown of [
    result.sources,
    result.channels,
    result.campaigns,
    result.entryPages,
  ]) {
    let { sessions, convertedSessions, completions } = result.summary;
    for (const row of breakdown) {
      sessions -= row.sessions;
      convertedSessions -= row.convertedSessions;
      completions -= row.completions;
    }
    if (sessions > 0) {
      breakdown.push({
        value: "Other",
        other: true,
        ...metrics(sessions, convertedSessions, completions),
      });
    }
  }
  return result;
}
