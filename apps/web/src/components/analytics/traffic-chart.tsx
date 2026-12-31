"use client";

import type {
  DateRange,
  TimeInterval,
  TimeSeriesPoint,
  TimeSeriesResult,
} from "@tidemeter/analytics";
import { getPreviousPeriod } from "@/lib/utils/date";
import { ChartNotes, visibleNotes, type ChartNotesProps } from "./chart-notes";
import { TimeSeriesChart } from "./time-series-chart";

interface Props extends ChartNotesProps {
  series: TimeSeriesResult;
  previous: TimeSeriesPoint[];
  comparison?: DateRange;
}

// Both databases omit empty intervals. Fill each UTC calendar separately so
// a missing day in one period never shifts all later comparisons.
function calendarBuckets(
  range: DateRange,
  interval: TimeInterval,
  data: TimeSeriesPoint[],
  limit: number,
) {
  // PostgreSQL uses a timestamp with a UTC suffix. ClickHouse may return
  // a bare calendar date or an hour with no timezone.
  const key = (date: string) =>
    date.slice(0, 10) + (interval === "hour" ? date.slice(11, 13) : "");
  const byDate = new Map(data.map((point) => [key(point.date), point]));
  const cursor = new Date(range.from);
  cursor.setUTCMinutes(0, 0, 0);
  if (interval !== "hour") cursor.setUTCHours(0);
  if (interval === "week") {
    cursor.setUTCDate(cursor.getUTCDate() - ((cursor.getUTCDay() + 6) % 7));
  }
  if (interval === "month") cursor.setUTCDate(1);

  const points: TimeSeriesPoint[] = [];
  while (cursor <= range.to && points.length < limit) {
    const date = cursor.toISOString();
    points.push(
      byDate.get(key(date)) ?? { date, visitors: 0, pageviews: 0, sessions: 0 },
    );
    if (interval === "month") cursor.setUTCMonth(cursor.getUTCMonth() + 1);
    else if (interval === "hour") cursor.setUTCHours(cursor.getUTCHours() + 1);
    else cursor.setUTCDate(cursor.getUTCDate() + (interval === "week" ? 7 : 1));
  }
  return points;
}

export function trafficSeries(
  series: TimeSeriesResult,
  previous: TimeSeriesPoint[],
  dateRange: DateRange,
  comparison?: DateRange,
) {
  const { interval, data } = series;
  if (!data.length && !previous.length) return { data };
  // A hand-edited URL can span millennia. Keep the original sparse series
  // instead of generating an unbounded number of empty chart points.
  const maxBuckets = 2000;
  const current = calendarBuckets(dateRange, interval, data, maxBuckets + 1);
  if (current.length > maxBuckets) return { data };
  const previousData = calendarBuckets(
    comparison ?? getPreviousPeriod(dateRange),
    interval,
    previous,
    current.length,
  );
  return { data: current, previousData };
}

export function TrafficChart({
  series,
  previous,
  comparison,
  ...notes
}: Props) {
  const visible = visibleNotes(notes);
  return (
    <TimeSeriesChart
      {...trafficSeries(series, previous, notes.dateRange, comparison)}
      customComparison={!!comparison}
      interval={series.interval}
      notes={visible}
      isLoading={false}
    >
      <ChartNotes {...notes} visible={visible} />
    </TimeSeriesChart>
  );
}
