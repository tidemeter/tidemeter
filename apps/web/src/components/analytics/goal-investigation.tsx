"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import type {
  GoalDefinition,
  GoalSession,
  StatsFilter,
} from "@tidemeter/analytics";
import { Button, Card, cn, type DateRange } from "@tidemeter/ui";
import type { GoalPoint, SourceComparison } from "@/lib/goal-trends";
import { reportParams } from "./use-report";
import type { ChartNotesProps } from "./chart-notes";
import { GoalTrendChart } from "./goal-trend-chart";

interface Props extends ChartNotesProps {
  dateRange: DateRange;
  baseline: string;
  points: GoalPoint[];
  changes: SourceComparison;
  goal: GoalDefinition;
  filters: StatsFilter[];
}

const number = new Intl.NumberFormat("en-US");
const signed = new Intl.NumberFormat("en-US", { signDisplay: "exceptZero" });
const date = new Intl.DateTimeFormat("en-US", {
  month: "short",
  day: "numeric",
  year: "numeric",
  hour: "2-digit",
  minute: "2-digit",
  hourCycle: "h23",
  timeZone: "UTC",
});

export function SourceInsight({ changes }: { changes: SourceComparison }) {
  const [leader, second] = changes.rows;
  if (!leader?.delta) return null;
  const amount = number.format(Math.abs(leader.delta));
  const metric = Math.abs(leader.delta) === 1 ? "completion" : "completions";
  // A net decline can conceal offsetting gains. Only credit one source
  // with the entire difference when every other source was flat.
  return (
    <p className="text-sm wrap-anywhere">
      <strong>{leader.source}</strong>{" "}
      {!second?.delta
        ? `accounts for the entire ${leader.delta < 0 ? "drop" : "increase"} of ${amount} ${metric}`
        : `had ${amount} ${leader.delta < 0 ? "fewer" : "more"} ${metric}`}{" "}
      ({number.format(leader.previous)} → {number.format(leader.current)}).
    </p>
  );
}

export function GoalInvestigation({
  points,
  changes,
  goal,
  filters,
  ...chart
}: Props) {
  const [selected, setSelected] = useState<number | null>(null);
  const { websiteId, dateRange } = chart;
  const params = reportParams(
    dateRange,
    filters,
    new URLSearchParams({ ...goal }),
  );
  if (selected !== null) params.set("point", String(selected));
  const url = `/api/stats/${websiteId}/goals?${params}`;

  return (
    <>
      <GoalTrendChart
        {...chart}
        points={points}
        selected={selected}
        onSelect={setSelected}
      />
      <SourcePanel
        baseline={chart.baseline}
        key={url}
        url={url}
        websiteId={websiteId}
        filters={filters}
        dateRange={dateRange}
        initial={selected === null ? changes : null}
        point={selected === null ? undefined : points[selected]}
        clear={() => setSelected(null)}
      />
    </>
  );
}

// Each panel is keyed by its URL. Cancel outstanding reads on a new selection.
function useDetail<T>(url: string, initial: T | null = null) {
  const [data, setData] = useState<T | null>(null);
  const [error, setError] = useState(false);
  useEffect(() => {
    if (initial) return;
    const controller = new AbortController();
    async function read() {
      try {
        const response = await fetch(url, {
          credentials: "include",
          signal: controller.signal,
          cache: "no-store",
        });
        if (!response.ok) throw new Error();
        setData(await response.json());
      } catch {
        if (!controller.signal.aborted) setError(true);
      }
    }
    void read();
    return () => controller.abort();
  }, [url, initial]);
  return { data: initial ?? data, error };
}

interface VisitContext {
  websiteId: string;
  filters: StatsFilter[];
  dateRange: DateRange;
}

function SourcePanel({
  baseline,
  url,
  initial,
  point,
  clear,
  ...context
}: VisitContext & {
  url: string;
  baseline: string;
  initial: SourceComparison | null;
  point?: GoalPoint;
  clear: () => void;
}) {
  const { data, error } = useDetail(url, initial);
  const paired = point?.previous !== null;
  // A point opens all sources (""). The full report waits for a selection.
  const [source, setSource] = useState<string | null>(point ? "" : null);
  const [period, setPeriod] = useState<"current" | "previous" | null>(null);
  // A disappeared source only has contributing visits in the prior period.
  const selection = data?.rows.find((row) => row.source === source) ?? data;
  const active = period ?? (selection?.current ? "current" : "previous");
  const params = new URLSearchParams({ sessions: active });
  if (source) params.set("source", source);
  const sessionsUrl = `${url}&${params}`;

  function inspect(value: string) {
    setSource(value);
    setPeriod(null);
  }

  return (
    <Card
      id="goal-sources"
      className="min-w-0 scroll-mt-20 overflow-hidden text-sm"
    >
      <div className="space-y-2 p-4 sm:p-5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="text-base font-semibold">
            {paired ? "Completion changes by source" : "Completions by source"}
          </h2>
          {point && (
            <Button variant="secondary" size="sm" onClick={clear}>
              Entire range
            </Button>
          )}
        </div>
        {point && (
          <p className="text-xs text-gray-500 dark:text-gray-400">
            {date.formatRange(new Date(point.from), new Date(point.to))} UTC ·{" "}
            {point.previousFrom && point.previousTo
              ? `${baseline} ${date.formatRange(
                  new Date(point.previousFrom),
                  new Date(point.previousTo),
                )} UTC`
              : "Outside comparison period"}
          </p>
        )}
        {point && data && <SourceInsight changes={data} />}
        {error ? (
          <p role="alert">
            Could not load sources. Choose Entire range, then select the
            interval again.
          </p>
        ) : !data ? (
          <p role="status">Loading sources…</p>
        ) : !data.rows.length ? (
          <p>No completions for this selection.</p>
        ) : (
          <p className="text-xs text-gray-500 dark:text-gray-400">
            {paired && "Ranked by size of change. "}Select a source to inspect
            converting sessions.
          </p>
        )}
      </div>
      {data && data.rows.length > 0 && (
        <>
          <SourceTable
            baseline={baseline}
            changes={data}
            selected={source}
            inspect={inspect}
          />
          <div className="space-y-3 border-t border-gray-100 p-4 sm:p-5 dark:border-gray-800">
            {source === null ? (
              <Button variant="secondary" size="sm" onClick={() => inspect("")}>
                View converting sessions
              </Button>
            ) : (
              <>
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <h3 className="font-semibold wrap-anywhere">
                    Converting sessions · {source || "All sources"}
                  </h3>
                  <div className="flex flex-wrap items-center gap-1">
                    {source && (
                      <Button
                        variant="ghost"
                        size="sm"
                        onClick={() => inspect("")}
                      >
                        All sources
                      </Button>
                    )}
                    {paired &&
                      (["current", "previous"] as const).map((value) => (
                        <Button
                          key={value}
                          size="sm"
                          variant={value === active ? "secondary" : "ghost"}
                          aria-pressed={value === active}
                          onClick={() => setPeriod(value)}
                        >
                          {value === "current" ? "Current" : baseline}
                        </Button>
                      ))}
                  </div>
                </div>
                <SessionList
                  key={sessionsUrl}
                  url={sessionsUrl}
                  {...context}
                  comparison={active === "previous"}
                />
              </>
            )}
          </div>
        </>
      )}
    </Card>
  );
}

function SourceTable({
  baseline,
  changes,
  selected,
  inspect,
}: {
  baseline: string;
  changes: SourceComparison;
  selected: string | null;
  inspect: (source: string) => void;
}) {
  const { rows, current, previous, remaining } = changes;
  const otherCurrent =
    current - rows.reduce((sum, row) => sum + row.current, 0);
  const otherPrevious =
    previous === null
      ? null
      : previous - rows.reduce((sum, row) => sum + (row.previous ?? 0), 0);
  const max = Math.abs(rows[0].delta ?? 0);
  return (
    <div className="overflow-x-auto">
      <table className="w-full text-right text-xs tabular-nums sm:text-sm">
        <caption className="sr-only">
          Completions by session entry source
        </caption>
        <thead className="bg-gray-50 text-xs text-gray-500 dark:bg-gray-800/60 dark:text-gray-400">
          <tr>
            <th scope="col" className="px-3 py-2.5 text-left sm:px-5">
              Source
            </th>
            <th scope="col" className="px-2">
              {baseline}
            </th>
            <th scope="col" className="px-2">
              Current
            </th>
            <th scope="col" className="px-3 sm:px-5">
              Change
            </th>
          </tr>
        </thead>
        <tbody className="divide-y divide-gray-100 dark:divide-gray-800">
          {rows.map((row) => (
            <tr
              key={row.source}
              className={cn(
                selected === row.source &&
                  "bg-primary-50 dark:bg-primary-500/10",
              )}
            >
              <th scope="row" className="max-w-64 px-3 text-left sm:px-5">
                <button
                  className="cursor-pointer py-3 text-left font-medium wrap-anywhere text-primary-700 hover:underline dark:text-primary-400"
                  aria-pressed={selected === row.source}
                  onClick={() => inspect(row.source)}
                >
                  {row.source}
                </button>
              </th>
              <td className="px-2">
                {row.previous === null ? "—" : number.format(row.previous)}
              </td>
              <td className="px-2">{number.format(row.current)}</td>
              <td className="px-3 sm:px-5">
                {row.delta === null ? (
                  "—"
                ) : (
                  <div
                    className={cn(
                      "flex items-center justify-end gap-3 font-semibold",
                      row.delta < 0 && "text-rose-700 dark:text-rose-400",
                      row.delta > 0 && "text-emerald-700 dark:text-emerald-400",
                    )}
                  >
                    {max > 0 && (
                      <span aria-hidden className="hidden w-24 sm:block">
                        <span
                          className="ml-auto block h-1.5 rounded-full bg-current opacity-65"
                          style={{
                            width: (Math.abs(row.delta) / max) * 100 + "%",
                          }}
                        />
                      </span>
                    )}
                    <span className="min-w-10">{signed.format(row.delta)}</span>
                  </div>
                )}
              </td>
            </tr>
          ))}
          {remaining > 0 && (
            <tr>
              <th scope="row" className="px-3 py-3 text-left sm:px-5">
                {number.format(remaining)} other{" "}
                {remaining === 1 ? "source" : "sources"}
              </th>
              <td className="px-2">
                {otherPrevious === null ? "—" : number.format(otherPrevious)}
              </td>
              <td className="px-2">{number.format(otherCurrent)}</td>
              <td className="px-3 sm:px-5">
                {otherPrevious === null
                  ? "—"
                  : signed.format(otherCurrent - otherPrevious)}
              </td>
            </tr>
          )}
        </tbody>
        <tfoot className="border-t border-gray-200 font-semibold dark:border-gray-700">
          <tr>
            <th scope="row" className="px-3 py-3 text-left sm:px-5">
              Total
            </th>
            <td className="px-2">
              {previous === null ? "—" : number.format(previous)}
            </td>
            <td className="px-2">{number.format(current)}</td>
            <td className="px-3 sm:px-5">
              {previous === null ? "—" : signed.format(current - previous)}
            </td>
          </tr>
        </tfoot>
      </table>
    </div>
  );
}

function SessionList({
  comparison,
  url,
  websiteId,
  dateRange,
  filters,
}: VisitContext & { url: string; comparison: boolean }) {
  const { data, error } = useDetail<{ sessions: GoalSession[] }>(url);
  if (error)
    return <p role="alert">Could not load sessions. Try another selection.</p>;
  if (!data) return <p role="status">Loading sessions…</p>;
  if (!data.sessions.length)
    return <p>No converting sessions available in this period.</p>;

  return (
    <>
      <p className="text-xs text-gray-500 dark:text-gray-400">
        Up to 20 recent visits by first matching pageview (UTC). Open a visit to
        see its journey.
      </p>
      <ul className="max-h-72 divide-y divide-gray-100 overflow-y-auto dark:divide-gray-800">
        {data.sessions.map((session) => {
          const search = reportParams(dateRange, filters);
          search.set("session", session.sessionId);
          if (comparison) search.set("sessionPeriod", "previous");
          return (
            <li key={session.visitorId + ":" + session.sessionId}>
              <Link
                prefetch={false}
                href={`/${websiteId}/visitors/${encodeURIComponent(session.visitorId)}?${search}`}
                className="flex flex-wrap items-center justify-between gap-2 py-3 hover:text-primary-600 dark:hover:text-primary-400"
              >
                <span className="min-w-0 flex-1 basis-40">
                  <strong className="block truncate font-medium">
                    {session.source} · {session.entryPage}
                  </strong>
                  <time
                    className="text-xs text-gray-500 dark:text-gray-400"
                    dateTime={session.firstView}
                  >
                    {date.format(new Date(session.firstView))} UTC
                  </time>
                </span>
                <span className="text-xs tabular-nums">
                  {session.completions}{" "}
                  {session.completions === 1 ? "completion" : "completions"} ↗
                </span>
              </Link>
            </li>
          );
        })}
      </ul>
    </>
  );
}
