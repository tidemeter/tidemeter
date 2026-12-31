"use client";

import {
  CartesianGrid,
  Line,
  LineChart,
  ReferenceLine,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import type { GoalMetrics } from "@tidemeter/analytics";
import { Card } from "@tidemeter/ui";
import type { ChartNote } from "@/lib/chart-notes";
import { formatGoalRate, type GoalPoint } from "@/lib/goal-trends";
import { formatNumber } from "@/lib/utils/date";
import { ChartNotes, visibleNotes, type ChartNotesProps } from "./chart-notes";

interface Props extends ChartNotesProps {
  baseline?: string;
  points: GoalPoint[];
  selected: number | null;
  onSelect: (index: number | null) => void;
}

const dateOptions = {
  timeZone: "UTC",
  month: "short",
  day: "numeric",
} as const;
const day = new Intl.DateTimeFormat("en-US", dateOptions);
const date = new Intl.DateTimeFormat("en-US", {
  ...dateOptions,
  year: "numeric",
});
const time = new Intl.DateTimeFormat("en-US", {
  ...dateOptions,
  year: "numeric",
  hour: "2-digit",
  minute: "2-digit",
  hourCycle: "h23",
});

function period(from: string, to: string) {
  const fullDays =
    from.endsWith("T00:00:00.000Z") && to.endsWith("T23:59:59.999Z");
  // Node and browsers can use different spaces around the range separator.
  // The server-rendered option text must match during hydration.
  return (fullDays ? date : time)
    .formatRange(new Date(from), new Date(to))
    .replace(/\s+/g, " ");
}

function summary({ conversionRate, completions }: GoalMetrics) {
  if (conversionRate === null) return "No eligible sessions · 0 completions";
  const rate = formatGoalRate(conversionRate);
  const count = completions.toLocaleString("en-US");
  return `${rate} · ${count} ${completions === 1 ? "completion" : "completions"}`;
}

function sessionCounts({ convertedSessions, sessions }: GoalMetrics) {
  if (!sessions) return null;
  const converted = convertedSessions.toLocaleString("en-US");
  const total = sessions.toLocaleString("en-US");
  return `${converted} of ${total} ${sessions === 1 ? "session" : "sessions"} converted`;
}

// Prefer the tick labeled with the note's date. A weekly interval or the
// trailing partial day may have no matching tick, so fall back to overlap.
export function goalNoteMarkers(points: GoalPoint[], notes: ChartNote[]) {
  const markers = new Map<string, ChartNote[]>();
  for (const note of notes) {
    const point =
      points.find(({ from }) => from.startsWith(note.date)) ??
      points.find(
        ({ from, to }) =>
          from.slice(0, 10) < note.date && note.date <= to.slice(0, 10),
      );
    if (point) {
      markers.set(point.from, [...(markers.get(point.from) ?? []), note]);
    }
  }
  return markers;
}

function TrendTooltip({
  baseline,
  point,
  notes,
}: {
  baseline: string;
  point: GoalPoint;
  notes?: ChartNote[];
}) {
  return (
    <div className="max-w-60 space-y-2 rounded-xl border border-gray-200 bg-white px-3 py-2 text-xs whitespace-normal tabular-nums shadow-lg dark:border-gray-700 dark:bg-gray-900">
      <div>
        <p className="font-semibold">{period(point.from, point.to)}</p>
        <p className="text-primary-600 dark:text-primary-400">
          {summary(point.current)}
        </p>
        {sessionCounts(point.current)}
      </div>
      {point.previous && point.previousFrom && point.previousTo ? (
        <div>
          <p className="font-medium">
            {baseline} · {period(point.previousFrom, point.previousTo)}
          </p>
          <p className="text-gray-500 dark:text-gray-400">
            {summary(point.previous)}
          </p>
          {sessionCounts(point.previous)}
        </div>
      ) : (
        <p>Outside comparison period</p>
      )}
      {notes?.slice(0, 2).map((note) => (
        <p key={note.date + note.text} className="line-clamp-2 wrap-anywhere">
          <span className="font-medium text-amber-700 dark:text-amber-400">
            {day.format(new Date(note.date))}
          </span>{" "}
          {note.text}
        </p>
      ))}
    </div>
  );
}

const metrics = [
  { key: "conversionRate", label: "Conversion rate" },
  { key: "completions", label: "Completions" },
] as const;
const tick = { fontSize: 11, fill: "#94a3b8" };
const axis = { tick, axisLine: false, tickLine: false };

export function GoalTrendChart({
  baseline = "Previous",
  points,
  selected,
  onSelect,
  ...notes
}: Props) {
  const visible = visibleNotes(notes);
  const markers = goalNoteMarkers(points, visible);
  const selection = selected === null ? undefined : points[selected];
  const first = points[0];
  const hasSessions = points.some(
    ({ current, previous }) =>
      current.sessions > 0 || (previous?.sessions ?? 0) > 0,
  );
  const hourly = Date.parse(first.to) - Date.parse(first.from) + 1 < 86_400_000;

  return (
    <Card className="min-w-0 p-4 sm:p-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 className="text-base font-semibold">Goal trends</h2>
        <div className="flex gap-4 text-xs text-gray-600 dark:text-gray-300">
          <span className="flex items-center gap-1.5">
            <span className="w-5 border-t-2 border-blue-500" />
            Current period
          </span>
          <span className="flex items-center gap-1.5">
            <span className="w-5 border-t-2 border-dashed border-slate-400" />
            {baseline} period
          </span>
        </div>
      </div>
      <div className="mt-4 grid gap-5 lg:grid-cols-2">
        {metrics.map(({ key, label }) => (
          <section key={key} className="relative min-w-0">
            <h3 className="text-sm font-medium">{label}</h3>
            {key === "conversionRate" && !hasSessions && (
              <p className="pointer-events-none absolute inset-x-0 top-1/2 text-center text-xs text-gray-500 dark:text-gray-400">
                No eligible sessions in the displayed intervals
              </p>
            )}
            <ResponsiveContainer
              width="100%"
              height={190}
              className="cursor-pointer"
            >
              <LineChart
                data={points}
                margin={{ top: 16, right: 12, bottom: 0, left: 0 }}
                onClick={(state) => {
                  const index = state?.activeTooltipIndex;
                  if (index == null) return;
                  const point = points[index];
                  if (point)
                    onSelect(point.index === selected ? null : point.index);
                }}
              >
                <CartesianGrid
                  vertical={false}
                  strokeDasharray="3 3"
                  stroke="#94a3b8"
                  strokeOpacity={0.3}
                />
                <XAxis
                  dataKey="from"
                  padding={{ left: 6, right: 6 }}
                  tickFormatter={(value: string) =>
                    hourly ? value.slice(11, 16) : day.format(new Date(value))
                  }
                  {...axis}
                  minTickGap={18}
                  interval="preserveStartEnd"
                />
                <YAxis
                  width={44}
                  padding={{ top: 5, bottom: 5 }}
                  {...axis}
                  allowDecimals={key === "conversionRate"}
                  tickFormatter={
                    key === "conversionRate"
                      ? (value) => `${value}%`
                      : formatNumber
                  }
                />
                <Tooltip
                  filterNull={false}
                  isAnimationActive={false}
                  content={({ active, label }) => {
                    const point = points.find(({ from }) => from === label);
                    return active && point ? (
                      <TrendTooltip
                        baseline={baseline}
                        point={point}
                        notes={markers.get(point.from)}
                      />
                    ) : null;
                  }}
                />
                {selection && (
                  <ReferenceLine
                    x={selection.from}
                    stroke="#3b82f6"
                    strokeWidth={3}
                    strokeOpacity={0.45}
                  />
                )}
                {Array.from(markers.keys(), (from) => (
                  <ReferenceLine
                    key={from}
                    x={from}
                    stroke="#f59e0b"
                    strokeDasharray="4 4"
                    label={{
                      value: "◆",
                      position: "top",
                      fill: "#f59e0b",
                      fontSize: 12,
                    }}
                  />
                ))}
                <Line
                  dataKey={`previous.${key}`}
                  stroke="#94a3b8"
                  strokeWidth={2}
                  strokeDasharray="5 4"
                  dot={{ r: 1.5 }}
                  isAnimationActive={false}
                />
                <Line
                  dataKey={`current.${key}`}
                  stroke="#3b82f6"
                  strokeWidth={2}
                  dot={{ r: 2 }}
                  isAnimationActive={false}
                />
              </LineChart>
            </ResponsiveContainer>
          </section>
        ))}
      </div>
      <div className="mt-2 flex flex-wrap items-center justify-between gap-3 text-xs text-gray-500 dark:text-gray-400">
        <p>
          Grouped by first matching pageview (UTC).{" "}
          {selection ? (
            <a
              href="#goal-sources"
              className="font-medium text-primary-700 underline dark:text-primary-400"
            >
              View sources and sessions ↓
            </a>
          ) : (
            "Select a point to see its breakdown."
          )}
        </p>
        <label className="flex min-w-0 items-center gap-2 font-medium">
          Inspect
          <select
            aria-label="Inspect interval"
            className="min-w-0 max-w-80 truncate rounded-lg border border-gray-200 bg-white px-2 py-2 text-gray-800 dark:border-gray-700 dark:bg-gray-900 dark:text-gray-100"
            value={selected ?? ""}
            onChange={({ target }) =>
              onSelect(target.value ? Number(target.value) : null)
            }
          >
            <option value="">Entire range</option>
            {points.map((point) => {
              const label = `${period(point.from, point.to)} · ${summary(point.current)}`;
              const comparison = point.previous
                ? `${baseline} period ${summary(point.previous)}`
                : "Outside comparison period";
              return (
                <option
                  key={point.index}
                  value={point.index}
                  aria-label={`${label}. ${comparison}`}
                >
                  {label}
                </option>
              );
            })}
          </select>
        </label>
      </div>
      <ChartNotes
        {...notes}
        visible={visible}
        defaultDate={selection?.from.slice(0, 10)}
      />
    </Card>
  );
}
