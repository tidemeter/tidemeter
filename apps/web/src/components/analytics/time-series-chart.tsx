"use client";

import React, { useState, useEffect } from "react";
import {
  ResponsiveContainer,
  AreaChart,
  BarChart,
  Bar,
  Area,
  XAxis,
  YAxis,
  CartesianGrid,
  ReferenceLine,
  Tooltip,
} from "recharts";
import { Card } from "@tidemeter/ui";
import type { TimeInterval, TimeSeriesPoint } from "@tidemeter/analytics";
import type { ChartNote } from "@/lib/chart-notes";

interface TimeSeriesChartProps {
  data: TimeSeriesPoint[];
  previousData?: TimeSeriesPoint[];
  customComparison?: boolean;
  isLoading: boolean;
  interval?: TimeInterval;
  notes?: ChartNote[];
  children?: React.ReactNode;
}

const day = new Intl.DateTimeFormat("en-US", {
  month: "short",
  day: "numeric",
  timeZone: "UTC",
});
const fullDate = new Intl.DateTimeFormat("en-US", {
  month: "short",
  day: "numeric",
  year: "numeric",
  timeZone: "UTC",
});

const month = new Intl.DateTimeFormat("en-US", {
  month: "short",
  year: "numeric",
  timeZone: "UTC",
});

function formatDate(
  date: string,
  interval: TimeInterval = "day",
  full = false,
) {
  const start = new Date(date.slice(0, 10));
  if (interval === "month") return month.format(start);
  const label = (full ? fullDate : day).format(start);
  if (interval === "week") return `Week of ${label}`;
  if (interval === "hour") {
    const time = date.slice(11, 16);
    return full ? `${label}, ${time} UTC` : time;
  }
  return label;
}

// Match each note to the calendar bucket used by both databases.
export function noteMarkers(
  data: TimeSeriesPoint[],
  interval: TimeInterval,
  notes: ChartNote[],
) {
  const markers = new Map<string, ChartNote[]>();
  for (const note of notes) {
    let start = note.date;
    if (interval === "week") {
      const monday = new Date(note.date);
      monday.setUTCDate(monday.getUTCDate() - ((monday.getUTCDay() + 6) % 7));
      start = monday.toISOString().slice(0, 10);
    } else if (interval === "month") {
      start = note.date.slice(0, 7) + "-01";
    }
    // A date-only note marks the first visible hour when zoomed into a day.
    const point = data.find(({ date }) => date.startsWith(start));
    if (point) {
      markers.set(point.date, [...(markers.get(point.date) ?? []), note]);
    }
  }
  return markers;
}

function ChartSkeleton() {
  // Use deterministic heights to prevent server/client hydration mismatch
  const heights = [63, 76, 36, 71, 47, 54, 61, 75, 75, 40, 63, 60];
  return (
    <Card className="h-80 p-6">
      <div className="flex h-full flex-col justify-between">
        <div className="flex items-end gap-4 h-full pb-6">
          {heights.map((h, i) => (
            <div
              key={i}
              className="skeleton flex-1 rounded-sm"
              style={{ height: `${h}%` }}
            />
          ))}
        </div>
        <div className="skeleton h-3 w-full rounded" />
      </div>
    </Card>
  );
}

interface ChartPoint extends TimeSeriesPoint {
  prevVisitors?: number;
  prevPageviews?: number;
  prevDate?: string;
  notes?: ChartNote[];
}

interface ChartTooltipProps {
  active?: boolean;
  payload?: Array<{ payload?: ChartPoint }>;
  interval: TimeInterval;
  comparisonLabel: string;
}

function ChartTooltip({
  active,
  payload,
  interval,
  comparisonLabel,
}: ChartTooltipProps) {
  const data = payload?.[0]?.payload;
  if (!active || !data) return null;

  return (
    <div className="rounded-xl border border-gray-200 bg-white px-3 py-2 text-[13px] shadow-lg dark:border-gray-700 dark:bg-gray-900">
      <p className="mb-1 font-semibold text-gray-900 dark:text-white">
        {formatDate(data.date, interval, true)}
      </p>
      <p className="text-primary-600 dark:text-primary-400">
        Visitors: {data.visitors}
        {data.prevVisitors != null && (
          <span className="opacity-50"> vs {data.prevVisitors}</span>
        )}
      </p>
      <p className="text-violet-600 dark:text-violet-400">
        Pageviews: {data.pageviews}
        {data.prevPageviews != null && (
          <span className="opacity-50"> vs {data.prevPageviews}</span>
        )}
      </p>
      {data.prevDate && (
        <p className="mt-1 text-xs text-gray-400">
          {comparisonLabel} · {formatDate(data.prevDate, interval, true)}
        </p>
      )}
      {data.notes?.slice(0, 2).map((note) => (
        <p
          key={note.date + note.text}
          className="mt-1 max-w-56 whitespace-normal wrap-anywhere"
        >
          <span className="font-medium text-amber-700 dark:text-amber-400">
            {formatDate(note.date)}
          </span>{" "}
          {note.text}
        </p>
      ))}
      {data.notes && data.notes.length > 2 && (
        <p className="mt-1 text-xs text-gray-500">
          +{data.notes.length - 2} more
        </p>
      )}
    </div>
  );
}

type ChartStyle = "area" | "bar";

export function TimeSeriesChart({
  data,
  previousData,
  customComparison,
  isLoading,
  interval = "day",
  notes = [],
  children,
}: TimeSeriesChartProps) {
  const [mounted, setMounted] = useState(false);
  const [chartStyle, setChartStyle] = useState<ChartStyle>(() => {
    if (typeof window !== "undefined") {
      return (localStorage.getItem("tm-chart-style") as ChartStyle) || "area";
    }
    return "area";
  });

  useEffect(() => {
    // Small delay to let the DOM settle before rendering Recharts
    const timer = setTimeout(() => setMounted(true), 50);
    return () => clearTimeout(timer);
  }, []);

  function switchStyle(style: ChartStyle) {
    setChartStyle(style);
    localStorage.setItem("tm-chart-style", style);
  }

  if (isLoading || !mounted) {
    return <ChartSkeleton />;
  }

  if (data.length === 0) {
    return (
      <Card className="p-6">
        <div className="flex h-68 flex-col items-center justify-center">
          <svg
            className="mx-auto h-10 w-10 text-gray-300 dark:text-gray-600"
            fill="none"
            viewBox="0 0 24 24"
            stroke="currentColor"
            strokeWidth={1}
          >
            <path
              strokeLinecap="round"
              strokeLinejoin="round"
              d="M3.75 3v11.25A2.25 2.25 0 006 16.5h2.25M3.75 3h-1.5m1.5 0h16.5m0 0h1.5m-1.5 0v11.25A2.25 2.25 0 0118 16.5h-2.25m-7.5 0h7.5m-7.5 0l-1 3m8.5-3l1 3m0 0l.5 1.5m-.5-1.5h-9.5m0 0l-.5 1.5m.75-9l3-3 2.148 2.148A12.061 12.061 0 0116.5 7.605"
            />
          </svg>
          <p className="mt-2 text-sm text-gray-500 dark:text-gray-400">
            No data yet
          </p>
        </div>
        {children}
      </Card>
    );
  }

  const hasPrevious = previousData && previousData.length > 0;
  const comparisonLabel = customComparison ? "Comparison" : "Previous";
  const tooltip = (
    <ChartTooltip interval={interval} comparisonLabel={comparisonLabel} />
  );
  const markers = noteMarkers(data, interval, notes);
  const lines = Array.from(markers.keys(), (date) => (
    <ReferenceLine
      key={date}
      x={date}
      stroke="#f59e0b"
      strokeDasharray="4 4"
      label={{
        value: "◆",
        position: "insideTop",
        style: { fill: "#f59e0b" },
        offset: 0,
      }}
    />
  ));

  // TrafficChart supplies gap-filled calendars. A shorter comparison ends
  // at its own last bucket, leaving the rest of the primary axis unpaired.
  const chartData: ChartPoint[] = data.map((point, i) => ({
    ...point,
    notes: markers.get(point.date),
    ...(hasPrevious && previousData[i]
      ? {
          prevVisitors: previousData[i].visitors,
          prevPageviews: previousData[i].pageviews,
          prevDate: previousData[i].date,
        }
      : {}),
  }));

  const xAxisProps = {
    dataKey: "date" as const,
    tickFormatter: (date: string) => formatDate(date, interval),
    tick: { fontSize: 12, fill: "#94a3b8" },
    axisLine: false,
    tickLine: false,
  };

  const yAxisProps = {
    tick: { fontSize: 12, fill: "#94a3b8" },
    axisLine: false,
    tickLine: false,
    width: 40,
  };

  const gridProps = {
    strokeDasharray: "3 3",
    stroke: "#e5e7eb",
    vertical: false,
  };

  return (
    <Card className="animate-fade-in p-6">
      {/* Chart style toggle */}
      <div className="mb-4 flex flex-wrap items-center justify-end gap-2">
        {customComparison && hasPrevious && (
          <span className="mr-auto text-xs text-gray-500 dark:text-gray-400">
            {chartStyle === "area" ? "Dashed lines" : "Lighter bars"} show the
            comparison period.
          </span>
        )}
        <div className="inline-flex items-center rounded-lg border border-gray-200 bg-gray-50 p-0.5 dark:border-gray-700 dark:bg-gray-800/60">
          <button
            type="button"
            onClick={() => switchStyle("area")}
            className={`rounded-md px-2 py-1.5 transition-all ${
              chartStyle === "area"
                ? "bg-white text-gray-900 shadow-sm dark:bg-gray-700 dark:text-white"
                : "text-gray-500 hover:text-gray-700 dark:text-gray-400 dark:hover:text-gray-200"
            }`}
            title="Area chart"
          >
            <svg
              className="h-4 w-4"
              fill="none"
              viewBox="0 0 24 24"
              stroke="currentColor"
              strokeWidth={1.5}
            >
              <path
                strokeLinecap="round"
                strokeLinejoin="round"
                d="M2 17l4-5 4 3 4-6 4 3 4-4M2 17V7m0 10h20"
              />
            </svg>
          </button>
          <button
            type="button"
            onClick={() => switchStyle("bar")}
            className={`rounded-md px-2 py-1.5 transition-all ${
              chartStyle === "bar"
                ? "bg-white text-gray-900 shadow-sm dark:bg-gray-700 dark:text-white"
                : "text-gray-500 hover:text-gray-700 dark:text-gray-400 dark:hover:text-gray-200"
            }`}
            title="Bar chart"
          >
            <svg
              className="h-4 w-4"
              fill="none"
              viewBox="0 0 24 24"
              stroke="currentColor"
              strokeWidth={1.5}
            >
              <path
                strokeLinecap="round"
                strokeLinejoin="round"
                d="M3 21V13h4v8H3zm7 0V8h4v13h-4zm7 0V3h4v18h-4z"
              />
            </svg>
          </button>
        </div>
      </div>

      {chartStyle === "area" ? (
        <ResponsiveContainer width="100%" height={300}>
          <AreaChart data={chartData}>
            <defs>
              <linearGradient id="visitorsGradient" x1="0" y1="0" x2="0" y2="1">
                <stop offset="0%" stopColor="#3b82f6" stopOpacity={0.2} />
                <stop offset="100%" stopColor="#3b82f6" stopOpacity={0} />
              </linearGradient>
              <linearGradient
                id="pageviewsGradient"
                x1="0"
                y1="0"
                x2="0"
                y2="1"
              >
                <stop offset="0%" stopColor="#8b5cf6" stopOpacity={0.2} />
                <stop offset="100%" stopColor="#8b5cf6" stopOpacity={0} />
              </linearGradient>
            </defs>
            <CartesianGrid {...gridProps} />
            <XAxis {...xAxisProps} />
            <YAxis {...yAxisProps} />
            <Tooltip content={tooltip} />
            {lines}
            <Area
              type="monotone"
              dataKey="visitors"
              stroke="#3b82f6"
              fill="url(#visitorsGradient)"
              strokeWidth={2}
              dot={chartData.length === 1}
              name="Visitors"
              animationDuration={600}
            />
            <Area
              type="monotone"
              dataKey="pageviews"
              stroke="#8b5cf6"
              fill="url(#pageviewsGradient)"
              strokeWidth={2}
              dot={chartData.length === 1}
              name="Pageviews"
              animationDuration={600}
            />
            {hasPrevious && (
              <Area
                type="monotone"
                dataKey="prevVisitors"
                stroke="#3b82f6"
                fill="none"
                strokeWidth={1.5}
                strokeDasharray="4 3"
                strokeOpacity={0.45}
                dot={previousData.length === 1}
                name={`${comparisonLabel} visitors`}
                animationDuration={600}
              />
            )}
            {hasPrevious && (
              <Area
                type="monotone"
                dataKey="prevPageviews"
                stroke="#8b5cf6"
                fill="none"
                strokeWidth={1.5}
                strokeDasharray="4 3"
                strokeOpacity={0.45}
                dot={previousData.length === 1}
                name={`${comparisonLabel} pageviews`}
                animationDuration={600}
              />
            )}
          </AreaChart>
        </ResponsiveContainer>
      ) : (
        <ResponsiveContainer width="100%" height={300}>
          <BarChart data={chartData} barGap={customComparison ? 0 : 2}>
            <defs>
              <linearGradient id="visitorsBarGrad" x1="0" y1="0" x2="0" y2="1">
                <stop offset="0%" stopColor="#60a5fa" stopOpacity={0.9} />
                <stop offset="100%" stopColor="#3b82f6" stopOpacity={0.7} />
              </linearGradient>
              <linearGradient id="pageviewsBarGrad" x1="0" y1="0" x2="0" y2="1">
                <stop offset="0%" stopColor="#a78bfa" stopOpacity={0.9} />
                <stop offset="100%" stopColor="#8b5cf6" stopOpacity={0.7} />
              </linearGradient>
            </defs>
            <CartesianGrid {...gridProps} />
            <XAxis {...xAxisProps} />
            <YAxis {...yAxisProps} />
            <Tooltip content={tooltip} />
            {lines}
            <Bar
              dataKey="visitors"
              fill="url(#visitorsBarGrad)"
              radius={[4, 4, 0, 0]}
              name="Visitors"
              animationDuration={600}
            />
            {customComparison && hasPrevious && (
              <Bar
                dataKey="prevVisitors"
                fill="#3b82f6"
                fillOpacity={0.35}
                radius={[4, 4, 0, 0]}
                name="Comparison visitors"
                animationDuration={600}
              />
            )}
            <Bar
              dataKey="pageviews"
              fill="url(#pageviewsBarGrad)"
              radius={[4, 4, 0, 0]}
              name="Pageviews"
              animationDuration={600}
            />
            {customComparison && hasPrevious && (
              <Bar
                dataKey="prevPageviews"
                fill="#8b5cf6"
                fillOpacity={0.35}
                radius={[4, 4, 0, 0]}
                name="Comparison pageviews"
                animationDuration={600}
              />
            )}
          </BarChart>
        </ResponsiveContainer>
      )}
      {children}
    </Card>
  );
}
