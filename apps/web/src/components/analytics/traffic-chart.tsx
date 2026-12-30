"use client";

import { useState, type FormEvent } from "react";
import type {
  DateRange,
  TimeSeriesPoint,
  TimeSeriesResult,
} from "@tidemeter/analytics";
import { Button } from "@tidemeter/ui";
import type { ChartNote } from "@/lib/chart-notes";
import { TimeSeriesChart } from "./time-series-chart";
import { useWebsiteList } from "./use-website-list";

interface Props {
  websiteId: string;
  websiteUpdatedAt: string;
  canEdit: boolean;
  dateRange: DateRange;
  series: TimeSeriesResult;
  previous: TimeSeriesPoint[];
  notes: ChartNote[];
}

const fieldClass =
  "min-h-9 min-w-0 rounded-lg border border-gray-200 px-2 py-1.5 text-sm dark:border-gray-700 dark:bg-gray-900";

export function TrafficChart({
  websiteId,
  websiteUpdatedAt,
  canEdit,
  dateRange,
  series,
  previous,
  notes,
}: Props) {
  const { save, pending, error, clearError } = useWebsiteList(
    websiteId,
    websiteUpdatedAt,
  );
  const [editing, setEditing] = useState<ChartNote | "new" | null>(null);
  const from = dateRange.from.toISOString().slice(0, 10);
  const to = dateRange.to.toISOString().slice(0, 10);
  const visible = notes
    .filter((note) => note.date >= from && note.date <= to)
    .sort((a, b) => b.date.localeCompare(a.date));

  // Date and text are unique together. Keep the draft across refreshes only
  // while the original note still exists and hasn't changed.
  const draft =
    editing === "new"
      ? { date: to, text: "" }
      : visible.find(
          (note) => note.date === editing?.date && note.text === editing.text,
        );

  function edit(note: ChartNote | "new" | null) {
    clearError();
    setEditing(note);
  }

  function saveNotes(chartNotes: ChartNote[]) {
    save({ chartNotes }, () => setEditing(null));
  }

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!draft || pending || !canEdit) return;
    const form = new FormData(event.currentTarget);
    const note = {
      date: String(form.get("date")),
      text: String(form.get("text")).trim(),
    };
    saveNotes(
      editing === "new"
        ? [...notes, note]
        : notes.map((item) => (item === draft ? note : item)),
    );
  }

  function remove(note: ChartNote) {
    if (window.confirm("Delete this note for everyone on this website?")) {
      saveNotes(notes.filter((item) => item !== note));
    }
  }

  return (
    <TimeSeriesChart
      data={series.data}
      previousData={previous}
      interval={series.interval}
      notes={visible}
      isLoading={false}
    >
      {(canEdit || visible.length > 0) && (
        <section
          aria-label="Chart notes"
          className="mt-4 border-t border-gray-200 pt-4 dark:border-gray-800"
        >
          <div className="flex items-center justify-between gap-2">
            <h3 className="text-sm font-medium">
              Notes{" "}
              <span className="text-xs font-normal text-gray-500 dark:text-gray-400">
                UTC
              </span>
            </h3>
            {canEdit && !draft && (
              <Button
                size="sm"
                variant="secondary"
                disabled={pending}
                onClick={() => edit("new")}
              >
                Add note
              </Button>
            )}
          </div>
          {canEdit && draft && (
            <form
              onSubmit={submit}
              className="mt-3 flex flex-wrap items-end gap-2"
            >
              <label className="grid gap-1 text-xs font-medium">
                Date (UTC)
                <input
                  type="date"
                  name="date"
                  required
                  min={from}
                  max={to}
                  defaultValue={draft.date}
                  className={fieldClass}
                />
              </label>
              <label className="grid min-w-0 basis-full gap-1 text-xs font-medium sm:flex-1">
                Note
                <textarea
                  name="text"
                  rows={1}
                  required
                  autoFocus
                  maxLength={200}
                  defaultValue={draft.text}
                  placeholder="New pricing page launched"
                  className={`${fieldClass} field-sizing-content max-h-32`}
                />
              </label>
              <Button type="submit" loading={pending}>
                Save note
              </Button>
              <Button
                type="button"
                variant="ghost"
                disabled={pending}
                onClick={() => edit(null)}
              >
                Cancel
              </Button>
            </form>
          )}
          {error && (
            <p
              role="alert"
              className="mt-2 text-sm text-red-600 dark:text-red-400"
            >
              {error}
            </p>
          )}
          {visible.length > 0 && (
            <ul className="mt-2 max-h-56 divide-y divide-gray-100 overflow-y-auto text-sm dark:divide-gray-800">
              {visible.map((note) => (
                <li
                  key={note.date + note.text}
                  className="flex flex-wrap items-center gap-x-3 gap-y-1 py-2"
                >
                  <time
                    dateTime={note.date}
                    className="inline-flex items-center gap-2 text-xs tabular-nums text-gray-500 dark:text-gray-400"
                  >
                    <span
                      aria-hidden
                      className="size-2 rotate-45 rounded-[1px] bg-amber-500"
                    />
                    {note.date}
                  </time>
                  <span className="order-last basis-full whitespace-pre-line wrap-anywhere sm:order-none sm:flex-1">
                    {note.text}
                  </span>
                  {canEdit && !draft && (
                    <div className="ml-auto flex">
                      <Button
                        size="sm"
                        variant="ghost"
                        disabled={pending}
                        onClick={() => edit(note)}
                      >
                        Edit
                      </Button>
                      <Button
                        size="sm"
                        variant="ghost"
                        disabled={pending}
                        className="text-red-600 dark:text-red-400"
                        onClick={() => remove(note)}
                      >
                        Delete
                      </Button>
                    </div>
                  )}
                </li>
              ))}
            </ul>
          )}
        </section>
      )}
    </TimeSeriesChart>
  );
}
