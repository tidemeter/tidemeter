"use client";

import type { TimeSeriesPoint, TimeSeriesResult } from "@tidemeter/analytics";
import { ChartNotes, visibleNotes, type ChartNotesProps } from "./chart-notes";
import { TimeSeriesChart } from "./time-series-chart";

interface Props extends ChartNotesProps {
  series: TimeSeriesResult;
  previous: TimeSeriesPoint[];
}

export function TrafficChart({ series, previous, ...notes }: Props) {
  const visible = visibleNotes(notes);
  return (
    <TimeSeriesChart
      data={series.data}
      previousData={previous}
      interval={series.interval}
      notes={visible}
      isLoading={false}
    >
      <ChartNotes {...notes} visible={visible} />
    </TimeSeriesChart>
  );
}
