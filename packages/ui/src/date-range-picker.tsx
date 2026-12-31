"use client";

import React, { useEffect, useRef, useState } from "react";
import { Button } from "./button";
import { cn } from "./utils";

interface Period {
  from: Date;
  to: Date;
}

export interface DateRange extends Period {
  label: string;
  comparison?: Period;
}

interface DateRangePickerProps {
  value: DateRange;
  onChange: (range: DateRange) => void;
  allowComparison?: boolean;
  className?: string;
}

const presets: { label: string; getDates: () => Period }[] = [
  {
    label: "Today",
    getDates: () => {
      const now = new Date();
      const from = new Date(now.getFullYear(), now.getMonth(), now.getDate());
      return { from, to: now };
    },
  },
  {
    label: "Yesterday",
    getDates: () => {
      const now = new Date();
      const from = new Date(
        now.getFullYear(),
        now.getMonth(),
        now.getDate() - 1,
      );
      const to = new Date(
        now.getFullYear(),
        now.getMonth(),
        now.getDate() - 1,
        23,
        59,
        59,
        999,
      );
      return { from, to };
    },
  },
  {
    label: "Last 7 days",
    getDates: () => {
      const to = new Date();
      const from = new Date(to.getTime() - 7 * 24 * 60 * 60 * 1000);
      return { from, to };
    },
  },
  {
    label: "Last 30 days",
    getDates: () => {
      const to = new Date();
      const from = new Date(to.getTime() - 30 * 24 * 60 * 60 * 1000);
      return { from, to };
    },
  },
  {
    label: "Last 3 months",
    getDates: () => {
      const to = new Date();
      const from = new Date(to.getFullYear(), to.getMonth() - 3, to.getDate());
      return { from, to };
    },
  },
  {
    label: "Last 6 months",
    getDates: () => {
      const to = new Date();
      const from = new Date(to.getFullYear(), to.getMonth() - 6, to.getDate());
      return { from, to };
    },
  },
  {
    label: "Last 12 months",
    getDates: () => {
      const to = new Date();
      const from = new Date(to.getFullYear() - 1, to.getMonth(), to.getDate());
      return { from, to };
    },
  },
  {
    label: "This month",
    getDates: () => {
      const to = new Date();
      const from = new Date(to.getFullYear(), to.getMonth(), 1);
      return { from, to };
    },
  },
  {
    label: "This year",
    getDates: () => {
      const to = new Date();
      const from = new Date(to.getFullYear(), 0, 1);
      return { from, to };
    },
  },
];

const dates = new Intl.DateTimeFormat("en-US", {
  day: "numeric",
  month: "short",
  year: "numeric",
  timeZone: "UTC",
});

function formatRange({ from, to }: Period) {
  // Intl may use different spaces around the separator in Node and browsers.
  return dates.formatRange(from, to).replace(/\s+/g, " ");
}

export function DateRangePicker({
  value,
  onChange,
  allowComparison = false,
  className,
}: DateRangePickerProps) {
  const [isOpen, setIsOpen] = useState(false);

  return (
    <div className={cn("min-w-0", className)}>
      <button
        type="button"
        aria-haspopup="dialog"
        aria-expanded={isOpen}
        onClick={() => setIsOpen(true)}
        className="flex max-w-full cursor-pointer items-center gap-2 rounded-lg border border-gray-200 bg-white px-3 py-2 text-sm font-medium text-gray-700 shadow-sm hover:bg-gray-50 dark:border-gray-700 dark:bg-gray-900/50 dark:text-gray-200 dark:hover:bg-gray-800"
      >
        <svg
          className="h-4 w-4 shrink-0"
          fill="none"
          viewBox="0 0 24 24"
          stroke="currentColor"
          strokeWidth={2}
        >
          <path
            strokeLinecap="round"
            strokeLinejoin="round"
            d="M8 7V3m8 4V3m-9 8h10M5 21h14a2 2 0 002-2V7a2 2 0 00-2-2H5a2 2 0 00-2 2v12a2 2 0 002 2z"
          />
        </svg>
        <span className="text-left">
          {value.label === "Custom" ? formatRange(value) : value.label}
          {allowComparison && value.comparison && (
            <span className="block text-xs text-gray-500 dark:text-gray-400">
              vs {formatRange(value.comparison)}
            </span>
          )}
        </span>
      </button>
      {isOpen && (
        <DateDialog
          value={value}
          onChange={onChange}
          allowComparison={allowComparison}
          onClose={() => setIsOpen(false)}
        />
      )}
    </div>
  );
}

const fieldClass =
  "h-10 w-full min-w-0 rounded-lg border border-gray-200 bg-white px-2 text-sm font-normal text-gray-900 dark:border-gray-700 dark:bg-gray-950 dark:text-gray-100 dark:scheme-dark";

// Complete UTC dates supported by both PostgreSQL and ClickHouse DateTime.
const dateBounds = { min: "1970-01-01", max: "2106-02-06" };

function DateFields({
  period,
  comparison = false,
  onEdit,
}: {
  period?: Period;
  comparison?: boolean;
  onEdit: () => void;
}) {
  return (
    <div
      onInput={onEdit}
      className="grid grid-cols-2 items-end gap-3 max-[360px]:grid-cols-1"
    >
      <label className="grid min-w-0 gap-1">
        {comparison ? "Comparison start date" : "Start date"}
        <input
          type="date"
          {...dateBounds}
          name={comparison ? "compareFrom" : "from"}
          className={fieldClass}
          defaultValue={period?.from.toISOString().slice(0, 10)}
          required
        />
      </label>
      <label className="grid min-w-0 gap-1">
        {comparison ? "Comparison end date" : "End date"}
        <input
          type="date"
          {...dateBounds}
          name={comparison ? "compareTo" : "to"}
          className={fieldClass}
          defaultValue={period?.to.toISOString().slice(0, 10)}
          required
        />
      </label>
    </div>
  );
}

function readDates(form: FormData, period: "primary" | "comparison") {
  const comparison = period === "comparison";
  const start = String(form.get(comparison ? "compareFrom" : "from") ?? "");
  const end = String(form.get(comparison ? "compareTo" : "to") ?? "");
  if (start.length !== 10 || end.length !== 10 || start > end) {
    return `Enter a valid ${comparison ? "comparison" : "date"} range with the start on or before the end.`;
  }
  if (start < dateBounds.min || end > dateBounds.max) {
    return `Choose dates from ${dateBounds.min} through ${dateBounds.max}.`;
  }
  return {
    from: new Date(start + "T00:00:00.000Z"),
    to: new Date(end + "T23:59:59.999Z"),
  };
}

function DateDialog({
  value,
  allowComparison,
  onChange,
  onClose,
}: DateRangePickerProps & { onClose: () => void }) {
  const dialog = useRef<HTMLDialogElement>(null);
  const form = useRef<HTMLFormElement>(null);
  const [customComparison, setCustomComparison] = useState(!!value.comparison);
  const [primaryEdited, setPrimaryEdited] = useState(false);
  const [comparisonEdited, setComparisonEdited] = useState(false);
  const [error, setError] = useState("");
  useEffect(() => dialog.current?.showModal(), []);

  function apply(preset?: DateRange) {
    if (!form.current) return;

    // Only round dates the user edited. Presets and bookmarked ranges may
    // start or end partway through a day.
    const fields = new FormData(form.current);
    let range = preset ?? value;
    if (!preset && primaryEdited) {
      const dates = readDates(fields, "primary");
      if (typeof dates === "string") return setError(dates);
      range = { ...dates, label: "Custom" };
    }

    let comparison = customComparison ? value.comparison : undefined;
    if (
      allowComparison &&
      customComparison &&
      (!comparison || comparisonEdited)
    ) {
      const dates = readDates(fields, "comparison");
      if (typeof dates === "string") return setError(dates);
      comparison = dates;
    }
    dialog.current?.close();
    onChange({ ...range, comparison });
  }

  return (
    <dialog
      ref={dialog}
      aria-label="Date range"
      onClose={onClose}
      onClick={(event) => {
        if (event.target === event.currentTarget) event.currentTarget.close();
      }}
      className="m-auto max-h-[90dvh] w-[calc(100%-1.5rem)] max-w-xl rounded-2xl border border-gray-200 bg-white text-gray-900 shadow-xl backdrop:bg-gray-950/40 dark:border-gray-800 dark:bg-gray-900 dark:text-gray-100"
    >
      <div className="grid sm:grid-cols-[9rem_1fr]">
        <div className="grid grid-cols-3 gap-1 border-b border-gray-200 bg-gray-50 p-2 sm:grid-cols-1 sm:content-start sm:border-r sm:border-b-0 dark:border-gray-800 dark:bg-gray-950/50">
          {presets.map(({ label, getDates }) => (
            <button
              key={label}
              type="button"
              onClick={() => apply({ ...getDates(), label })}
              className={cn(
                "cursor-pointer rounded-lg px-1 py-2 text-xs font-medium hover:bg-gray-100 sm:px-3 sm:text-left sm:text-sm dark:hover:bg-gray-800",
                !primaryEdited && value.label === label
                  ? "bg-primary-50 text-primary-700 dark:bg-primary-500/10 dark:text-primary-400"
                  : "text-gray-700 dark:text-gray-200",
              )}
            >
              {label}
            </button>
          ))}
        </div>
        <form
          ref={form}
          onSubmit={(event) => {
            event.preventDefault();
            apply();
          }}
          onChange={() => setError("")}
          noValidate
          className="flex min-w-0 flex-col gap-4 p-4 text-xs font-medium sm:p-5"
        >
          <div>
            <h2 className="text-base font-semibold">Custom dates</h2>
            <p className="mt-1 font-normal text-gray-500 dark:text-gray-400">
              Custom ranges include both dates in UTC.
            </p>
          </div>
          <DateFields period={value} onEdit={() => setPrimaryEdited(true)} />
          {allowComparison && (
            <label className="grid gap-1">
              Compare with
              <select
                className={fieldClass}
                value={customComparison ? "custom" : "previous"}
                onChange={(event) =>
                  setCustomComparison(event.target.value === "custom")
                }
              >
                <option value="previous">Previous period</option>
                <option value="custom">Custom dates</option>
              </select>
            </label>
          )}
          {allowComparison && customComparison && (
            <DateFields
              comparison
              period={value.comparison}
              onEdit={() => setComparisonEdited(true)}
            />
          )}
          {error && (
            <p role="alert" className="text-red-600 dark:text-red-400">
              {error}
            </p>
          )}
          <div className="mt-auto flex justify-end gap-2">
            <Button
              type="button"
              variant="ghost"
              onClick={() => dialog.current?.close()}
            >
              Cancel
            </Button>
            <Button type="submit">Apply</Button>
          </div>
        </form>
      </div>
    </dialog>
  );
}
