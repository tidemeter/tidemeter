"use client";

import { useState } from "react";
import type { GoalMetrics, GoalResult } from "@tidemeter/analytics";
import { Button, Card } from "@tidemeter/ui";
import type { getGoalComparison } from "@/lib/goal-report";
import { EventProperties } from "./event-properties";
import { GoalPicker, type GoalPickerProps } from "./goal-picker";

const dimensions = [
  { key: "sources", label: "Source" },
  { key: "channels", label: "Channel" },
  { key: "campaigns", label: "Campaign" },
  { key: "entryPages", label: "Entry page" },
] as const;

const metrics = [
  { key: "sessions", label: "Eligible sessions" },
  { key: "convertedSessions", label: "Converted sessions" },
  { key: "conversionRate", label: "Conversion rate" },
  { key: "completions", label: "Total completions" },
] as const;

function display(data: GoalMetrics, metric: keyof GoalMetrics) {
  const value = data[metric];
  if (value === null) return "—";
  if (metric === "conversionRate")
    return value > 0 && value < 0.01 ? "<0.01%" : `${value.toFixed(2)}%`;
  return value.toLocaleString("en-US");
}

type Comparison = Awaited<ReturnType<typeof getGoalComparison>>;

export function GoalsDashboard({
  comparison,
  ...picker
}: GoalPickerProps & { comparison: Comparison | null }) {
  const [showPrevious, setShowPrevious] = useState(false);
  const report = showPrevious ? comparison?.previous : comparison?.current;

  return (
    <>
      <GoalPicker
        key={`${picker.goal?.type}:${picker.goal?.value}`}
        {...picker}
      />
      {comparison && report ? (
        <>
          <GoalSummary {...comparison} />
          <GoalBreakdown
            report={report}
            showPrevious={showPrevious}
            onPeriodChange={setShowPrevious}
          />
          {picker.goal?.type === "event" && (
            <EventProperties
              current={comparison.current.properties}
              previous={comparison.previous.properties}
              completions={report.summary.completions}
              showPrevious={showPrevious}
            />
          )}
        </>
      ) : (
        <p className="text-center text-sm text-gray-500 dark:text-gray-400">
          Preview a goal to compare conversions by channel, source, campaign and
          entry page.
        </p>
      )}
    </>
  );
}

function GoalSummary({ current, previous }: Comparison) {
  return (
    <section aria-label="Same-session conversion" className="space-y-3">
      <h2 className="text-sm font-semibold tracking-wide text-gray-500 uppercase dark:text-gray-400">
        Same-session conversion
      </h2>
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        {metrics.map(({ key, label }) => (
          <Card key={key} className="p-4 tabular-nums">
            <h3 className="text-xs font-medium text-gray-500 dark:text-gray-400">
              {label}
            </h3>
            <p className="my-1 text-2xl font-bold tracking-tight">
              {display(current.summary, key)}
            </p>
            <p className="text-xs text-gray-500 dark:text-gray-400">
              Previous period{" "}
              <span className="font-medium">
                {display(previous.summary, key)}
              </span>
            </p>
          </Card>
        ))}
      </div>
      <p className="text-sm text-gray-500 dark:text-gray-400">
        A session qualifies with one matching pageview. Repeat completions count
        once toward the rate. Sessions end after 30 minutes of inactivity or at
        midnight UTC.
      </p>
      {current.summary.sessions > 0 && current.summary.completions === 0 && (
        <p role="status" className="text-sm font-medium">
          No completions in these sessions. Check the exact event name or path,
          filters and date range.
        </p>
      )}
    </section>
  );
}

function GoalBreakdown({
  report,
  showPrevious,
  onPeriodChange,
}: {
  report: GoalResult;
  showPrevious: boolean;
  onPeriodChange: (previous: boolean) => void;
}) {
  const [dimension, setDimension] = useState<(typeof dimensions)[number]>(
    dimensions[0],
  );
  const rows = report[dimension.key];

  return (
    <Card className="overflow-hidden">
      <div className="flex flex-wrap items-center justify-between gap-3 p-4">
        <div className="flex flex-wrap gap-1">
          {dimensions.map((item) => (
            <Button
              key={item.key}
              variant={dimension.key === item.key ? "secondary" : "ghost"}
              size="sm"
              aria-pressed={dimension.key === item.key}
              onClick={() => setDimension(item)}
            >
              {item.label}
            </Button>
          ))}
        </div>
        <label className="flex items-center gap-2 text-sm text-gray-600 dark:text-gray-300">
          <input
            type="checkbox"
            checked={showPrevious}
            onChange={(event) => onPeriodChange(event.target.checked)}
          />
          Show previous period
        </label>
      </div>
      {rows.length ? (
        <div className="overflow-x-auto">
          <table className="w-full text-right text-sm tabular-nums">
            <caption className="sr-only">
              Conversions by {dimension.label} for the{" "}
              {showPrevious ? "previous" : "current"} period
            </caption>
            <thead className="bg-gray-50 text-xs font-medium text-gray-500 dark:bg-gray-800/60 dark:text-gray-400">
              <tr>
                <th scope="col" className="px-5 py-3 text-left">
                  {dimension.label}
                </th>
                {metrics.map(({ key, label }) => (
                  <th key={key} scope="col" className="px-4 py-3">
                    {label}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody className="divide-y divide-gray-100 dark:divide-gray-800">
              {rows.map((row) => (
                <tr
                  key={row.other ? "other" : `value-${row.value}`}
                  className="hover:bg-gray-50 dark:hover:bg-gray-800/40"
                >
                  <th
                    scope="row"
                    className="max-w-72 min-w-36 px-5 py-3 text-left font-medium break-all"
                  >
                    {row.other ? "Other (remaining rows)" : row.value}
                  </th>
                  {metrics.map(({ key }) => (
                    <td key={key} className="px-4 py-3">
                      {renderMetric(row, key)}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : (
        <p className="px-5 py-8 text-center text-sm text-gray-500 dark:text-gray-400">
          No eligible sessions for this period. Try a wider date range or remove
          filters.
        </p>
      )}
      <p className="border-t border-gray-100 px-5 py-3 text-xs text-gray-500 dark:border-gray-800 dark:text-gray-400">
        Attribution uses the first event of the session. A recognized UTM medium
        determines the channel first, followed by the UTM source or external
        referrer.
      </p>
    </Card>
  );
}

function renderMetric(row: GoalMetrics, key: keyof GoalMetrics) {
  if (key !== "conversionRate") return display(row, key);

  return (
    <div className="flex items-center justify-end gap-3 font-semibold">
      <div className="hidden h-1.5 w-16 overflow-hidden rounded-full bg-gray-100 lg:block dark:bg-gray-800">
        <div
          className="h-full rounded-full bg-primary-500"
          style={{ width: `${row.conversionRate ?? 0}%` }}
        />
      </div>
      <span className="min-w-16">{display(row, key)}</span>
    </div>
  );
}
