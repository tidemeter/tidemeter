import { expect, it } from "vitest";
import { buildRetention } from "../retention";

it("uses each cohort's own account count and preserves gaps across a year boundary", () => {
  const query = {
    websiteId: "1",
    granularity: "month" as const,
    dateRange: { from: new Date("2024-12-01"), to: new Date("2025-02-14") },
  };
  const { cohorts } = buildRetention(query, [
    {
      cohort_start: "2024-12-01",
      activity_period: "2024-12-01",
      visitors: "4",
    },
    {
      cohort_start: "2024-12-01",
      activity_period: "2025-02-01",
      visitors: "1",
    },
    { cohort_start: "2025-02-01", activity_period: "2025-02-01", visitors: 2 },
  ]);
  expect(cohorts[0].lastPeriod).toBe(2);
  expect(cohorts[0].retention).toEqual([
    { period: 0, visitors: 4, percentage: 100 },
    { period: 2, visitors: 1, percentage: 25 },
  ]);
  expect(cohorts[1]).toMatchObject({ visitors: 2, lastPeriod: 0 });
  expect(buildRetention(query, []).cohorts).toEqual([]);
});
