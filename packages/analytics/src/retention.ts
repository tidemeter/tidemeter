import type {
  CohortGranularity,
  RetentionCohort,
  RetentionQuery,
  RetentionResult,
} from "./types";

export type RetentionRow = {
  cohort_start: string;
  activity_period: string;
  visitors: number | string;
};

function periodOffset(start: Date, end: Date, granularity: CohortGranularity) {
  if (granularity === "month") {
    return (
      (end.getUTCFullYear() - start.getUTCFullYear()) * 12 +
      end.getUTCMonth() -
      start.getUTCMonth()
    );
  }
  const days = (end.getTime() - start.getTime()) / 86_400_000;
  return Math.floor(granularity === "week" ? days / 7 : days);
}

// Both databases return UTC calendar dates, ordered by cohort and activity.
// The first row of each cohort is its full population (period zero).
export function buildRetention(
  { granularity, dateRange }: RetentionQuery,
  rows: RetentionRow[],
): RetentionResult {
  const cohorts: RetentionCohort[] = [];
  const end = new Date(Math.min(dateRange.to.getTime(), Date.now()));
  let cohort: RetentionCohort | undefined;

  for (const row of rows) {
    const start = new Date(row.cohort_start);
    const date = start.toISOString();
    const visitors = Number(row.visitors);
    if (cohort?.date !== date) {
      cohort = {
        date,
        visitors,
        lastPeriod: periodOffset(start, end, granularity),
        retention: [],
      };
      cohorts.push(cohort);
    }

    cohort.retention.push({
      period: periodOffset(start, new Date(row.activity_period), granularity),
      visitors,
      percentage: (visitors / cohort.visitors) * 100,
    });
  }
  return { granularity, cohorts };
}
