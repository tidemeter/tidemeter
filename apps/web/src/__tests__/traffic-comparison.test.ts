import { expect, it } from "vitest";
import { trafficSeries } from "@/components/analytics/traffic-chart";

const point = (date: string, visitors = 1) => ({
  date,
  visitors,
  pageviews: visitors,
  sessions: visitors,
});
const range = (from: string, to: string) => ({
  from: new Date(from),
  to: new Date(to),
});

it("aligns sparse calendar dates and stops at the end of a shorter comparison", () => {
  const { data, previousData } = trafficSeries(
    { interval: "day", data: [point("2026-03-02 00:00:00+00", 3)] },
    [point("2026-06-11", 5)],
    range("2026-03-01", "2026-03-03T23:59:59.999Z"),
    range("2026-06-11", "2026-06-12T23:59:59.999Z"),
  );
  expect(data.map((row) => row.visitors)).toEqual([0, 3, 0]);
  expect(previousData?.map((row) => row.visitors)).toEqual([5, 0]);
  expect(previousData?.[1].date.slice(0, 10)).toBe("2026-06-12");
});

it("matches hourly timestamps from both databases across UTC midnight", () => {
  const { data, previousData } = trafficSeries(
    { interval: "hour", data: [point("2026-03-02 00:00:00")] },
    [point("2026-03-01 20:00:00+00")],
    range("2026-03-01T23:00:00Z", "2026-03-02T01:59:59.999Z"),
  );
  expect(data.map((row) => row.visitors)).toEqual([0, 1, 0]);
  expect(previousData?.map((row) => row.visitors)).toEqual([1, 0, 0]);
});

it("anchors partial weeks on Monday even with no primary traffic", () => {
  const { data, previousData } = trafficSeries(
    { interval: "week", data: [] },
    [point("2026-02-02")],
    range("2026-03-01", "2026-03-02"),
    range("2026-02-01", "2026-02-28"),
  );
  expect(data.map((row) => row.date.slice(0, 10))).toEqual([
    "2026-02-23",
    "2026-03-02",
  ]);
  expect(previousData?.map((row) => row.visitors)).toEqual([0, 1]);
});

it("advances months by calendar boundaries, including leap years", () => {
  const { data } = trafficSeries(
    { interval: "month", data: [point("2024-02-01")] },
    [],
    range("2024-01-31", "2024-03-01"),
  );
  expect(data.map((row) => row.date.slice(0, 10))).toEqual([
    "2024-01-01",
    "2024-02-01",
    "2024-03-01",
  ]);
});
