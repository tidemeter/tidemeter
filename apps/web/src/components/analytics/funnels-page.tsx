"use client";

import React, { useState } from "react";
import { useRouter, usePathname } from "next/navigation";
import Link from "next/link";
import { Card, CardContent, Button, DateRangePicker, cn } from "@tidemeter/ui";
import type {
  FunnelResult,
  FunnelStepDefinition as FunnelStep,
} from "@tidemeter/analytics";
import type { ReportProps } from "@/lib/report";
import type { Funnel } from "@/payload-types";
import { FilterBar } from "./filter-bar";
import { useReport } from "./use-report";

type FunnelDefinition = Pick<Funnel, "id" | "name" | "steps">;

interface FunnelsPageProps extends ReportProps {
  funnels: Pick<Funnel, "id" | "name">[];
  selected?: FunnelDefinition;
  result: FunnelResult | null;
}

function FunnelChart({
  data,
  journeysUrl,
}: {
  data: FunnelResult;
  journeysUrl: string;
}) {
  if (!data.totalVisitors) {
    return (
      <p className="py-12 text-center text-sm text-gray-500 dark:text-gray-400">
        No visitors reached the first step. Try a wider date range or fewer
        filters.
      </p>
    );
  }

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h3 className="font-semibold">Visitor conversion</h3>
        <p className="text-sm text-gray-500 dark:text-gray-400">
          {data.convertedVisitors.toLocaleString()} of{" "}
          {data.totalVisitors.toLocaleString()} visitors
          <strong className="ml-3 text-lg tabular-nums text-emerald-600 dark:text-emerald-400">
            {data.overallConversionRate.toFixed(1)}%
          </strong>
        </p>
      </div>
      <ol className="space-y-5">
        {data.steps.map((step, i) => {
          const next = data.steps[i + 1];
          const dropped = next ? step.visitors - next.visitors : 0;
          const link = `${journeysUrl}&step=${i + 1}&outcome=`;
          return (
            <li key={i}>
              <div className="flex flex-wrap items-baseline justify-between gap-2 text-sm">
                <span className="font-medium break-all">
                  <span className="mr-2 text-gray-400">{i + 1}.</span>
                  {step.name}
                </span>
                <span className="tabular-nums">
                  {step.visitors ? (
                    <Link
                      href={link + "reached"}
                      prefetch={false}
                      className="font-medium text-primary-600 underline underline-offset-2 dark:text-primary-400"
                    >
                      {step.visitors.toLocaleString()} reached
                      <span className="sr-only">
                        {" "}
                        {step.name}. View journeys
                      </span>
                    </Link>
                  ) : (
                    "0 reached"
                  )}
                  <span className="ml-3 inline-block w-14 text-right">
                    {step.conversionRate.toFixed(1)}%
                  </span>
                </span>
              </div>
              <div className="mt-2 h-3 overflow-hidden rounded bg-gray-100 dark:bg-gray-800">
                <div
                  className={cn(
                    "h-full rounded",
                    next ? "bg-primary-500" : "bg-emerald-500",
                  )}
                  style={{ width: `${step.conversionRate}%` }}
                />
              </div>
              {next && dropped > 0 && (
                <Link
                  href={link + "dropped"}
                  prefetch={false}
                  className="mt-2 inline-block text-xs text-red-600 underline underline-offset-2 dark:text-red-400"
                >
                  {dropped.toLocaleString()} dropped off before {next.name} (
                  {next.dropoffRate.toFixed(1)}%)
                  <span className="sr-only">. View journeys</span>
                </Link>
              )}
            </li>
          );
        })}
      </ol>
      <p className="text-xs text-gray-500 dark:text-gray-400">
        Select a count to open User Journeys. Steps can span visits by the same
        daily visitor. Filters select visits, then all events in those visits
        within the date range count toward steps.
      </p>
    </div>
  );
}

// ── Create/Edit Funnel Dialog ────────────────────────────────────────

const emptyStep: FunnelStep = {
  name: "",
  matchType: "url_path",
  matchOperator: "equals",
  matchValue: "",
};

interface FunnelDialogProps {
  publicId: string;
  funnel?: FunnelDefinition;
  onSaved: (id: string) => void;
  onClose: () => void;
}

function FunnelDialog({
  publicId,
  funnel,
  onSaved,
  onClose,
}: FunnelDialogProps) {
  const isEdit = Boolean(funnel);
  const [name, setName] = useState(funnel?.name ?? "");
  const [steps, setSteps] = useState<FunnelStep[]>(
    funnel?.steps ?? [emptyStep, emptyStep],
  );
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");

  function updateStep(index: number, updates: Partial<FunnelStep>) {
    setSteps((prev) =>
      prev.map((s, i) => (i === index ? { ...s, ...updates } : s)),
    );
  }

  function addStep() {
    if (steps.length >= 10) return;
    setSteps((prev) => [...prev, emptyStep]);
  }

  function removeStep(index: number) {
    if (steps.length <= 2) return;
    setSteps((prev) => prev.filter((_, i) => i !== index));
  }

  async function handleSave() {
    if (!name.trim()) {
      setError("Funnel name is required");
      return;
    }
    const invalidStep = steps.find(
      (s) => !s.name.trim() || !s.matchValue.trim(),
    );
    if (invalidStep) {
      setError("All steps need a name and match value");
      return;
    }

    setSaving(true);
    setError("");

    try {
      // Edits go to the access-controlled funnel-by-id endpoint; creation goes
      // through the publicId-keyed proxy so the numeric website id never leaks.
      const url = funnel
        ? `/api/funnels/${funnel.id}`
        : `/api/dashboard/websites/${publicId}/funnels`;
      const method = isEdit ? "PATCH" : "POST";
      const body: Record<string, unknown> = { name, steps };

      const res = await fetch(url, {
        credentials: "include",
        method,
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
      });

      if (!res.ok) {
        const data = await res.json().catch(() => ({}));
        setError(
          data?.errors?.[0]?.message ||
            `Failed to ${isEdit ? "update" : "create"} funnel`,
        );
        return;
      }

      const { doc } = await res.json();
      onSaved(String(doc.id));
    } catch {
      setError(`Failed to ${isEdit ? "update" : "create"} funnel`);
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50">
      <div className="mx-4 w-full max-w-lg rounded-xl border border-gray-200 bg-white p-6 shadow-xl dark:border-gray-700 dark:bg-gray-900">
        <h2 className="text-lg font-bold text-gray-900 dark:text-white">
          {isEdit ? "Edit Funnel" : "Create Funnel"}
        </h2>

        <div className="mt-4 space-y-4">
          <div>
            <label className="mb-1 block text-sm font-medium text-gray-700 dark:text-gray-300">
              Funnel Name
            </label>
            <input
              type="text"
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="e.g. Signup Flow"
              className="w-full rounded-lg border border-gray-200 bg-white px-3 py-2 text-sm text-gray-900 dark:border-gray-700 dark:bg-gray-800 dark:text-white"
            />
          </div>

          <div className="space-y-3">
            <label className="block text-sm font-medium text-gray-700 dark:text-gray-300">
              Steps ({steps.length}/10)
            </label>
            {steps.map((step, i) => (
              <div
                key={i}
                className="rounded-lg border border-gray-200 bg-gray-50 p-3 dark:border-gray-800 dark:bg-gray-900/50"
              >
                <div className="mb-2 flex items-center justify-between">
                  <span className="text-xs font-semibold uppercase text-gray-400">
                    Step {i + 1}
                  </span>
                  {steps.length > 2 && (
                    <button
                      type="button"
                      onClick={() => removeStep(i)}
                      className="cursor-pointer text-xs text-red-400 hover:text-red-500"
                    >
                      Remove
                    </button>
                  )}
                </div>
                <div className="grid gap-2 sm:grid-cols-2">
                  <input
                    type="text"
                    placeholder="Step name"
                    value={step.name}
                    onChange={(e) => updateStep(i, { name: e.target.value })}
                    className="rounded border border-gray-200 bg-white px-2 py-1.5 text-sm dark:border-gray-700 dark:bg-gray-800 dark:text-white"
                  />
                  <select
                    value={step.matchType}
                    onChange={(e) =>
                      updateStep(i, {
                        matchType: e.target.value as FunnelStep["matchType"],
                      })
                    }
                    className="cursor-pointer rounded border border-gray-200 bg-white px-2 py-1.5 text-sm dark:border-gray-700 dark:bg-gray-800 dark:text-white"
                  >
                    <option value="url_path">Page URL</option>
                    <option value="event_name">Custom Event</option>
                  </select>
                  <select
                    value={step.matchOperator}
                    onChange={(e) =>
                      updateStep(i, {
                        matchOperator: e.target
                          .value as FunnelStep["matchOperator"],
                      })
                    }
                    className="cursor-pointer rounded border border-gray-200 bg-white px-2 py-1.5 text-sm dark:border-gray-700 dark:bg-gray-800 dark:text-white"
                  >
                    <option value="equals">Equals</option>
                    <option value="contains">Contains</option>
                    <option value="starts_with">Starts with</option>
                  </select>
                  <input
                    type="text"
                    placeholder={
                      step.matchType === "url_path"
                        ? "/pricing"
                        : "signup_click"
                    }
                    value={step.matchValue}
                    onChange={(e) =>
                      updateStep(i, { matchValue: e.target.value })
                    }
                    className="rounded border border-gray-200 bg-white px-2 py-1.5 text-sm dark:border-gray-700 dark:bg-gray-800 dark:text-white"
                  />
                </div>
              </div>
            ))}
            {steps.length < 10 && (
              <button
                type="button"
                onClick={addStep}
                className="flex w-full cursor-pointer items-center justify-center gap-1 rounded-lg border border-dashed border-gray-200 py-2 text-sm text-gray-500 hover:border-gray-400 hover:text-gray-600 dark:border-gray-700 dark:text-gray-400"
              >
                <svg
                  className="h-4 w-4"
                  fill="none"
                  viewBox="0 0 24 24"
                  stroke="currentColor"
                  strokeWidth={2}
                >
                  <path
                    strokeLinecap="round"
                    strokeLinejoin="round"
                    d="M12 4v16m8-8H4"
                  />
                </svg>
                Add Step
              </button>
            )}
          </div>

          {error && <p className="text-sm text-red-500">{error}</p>}
        </div>

        <div className="mt-6 flex justify-end gap-3">
          <Button variant="secondary" size="sm" onClick={onClose}>
            Cancel
          </Button>
          <Button size="sm" onClick={handleSave} disabled={saving}>
            {saving ? "Saving..." : isEdit ? "Save Changes" : "Create Funnel"}
          </Button>
        </div>
      </div>
    </div>
  );
}

// ── Main Funnels Page ────────────────────────────────────────────────

export function FunnelsPage(props: FunnelsPageProps) {
  const { websiteId, websiteName, funnels, selected, result, canEdit } = props;
  const { currentRange, onDateChange, filterBar, href } = useReport(props);
  const router = useRouter();
  const pathname = usePathname();
  const [dialog, setDialog] = useState<"create" | "edit" | null>(null);
  const [deleteFailed, setDeleteFailed] = useState(false);

  async function handleDeleteFunnel() {
    if (!selected || !window.confirm(`Delete “${selected.name}”?`)) return;
    try {
      const res = await fetch(`/api/funnels/${selected.id}`, {
        method: "DELETE",
        credentials: "include",
      });
      if (!res.ok) throw new Error();
      router.replace(href(pathname));
      router.refresh();
    } catch {
      setDeleteFailed(true);
    }
  }

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <div className="flex items-center gap-2 text-sm text-gray-500 dark:text-gray-400">
            <Link
              href={href(`/${websiteId}`)}
              className="hover:text-primary-600 dark:hover:text-primary-400"
            >
              {websiteName}
            </Link>
            <span>/</span>
            <span className="font-medium text-gray-900 dark:text-white">
              Funnels
            </span>
          </div>
          <h1 className="mt-1 text-2xl font-bold tracking-tight text-gray-900 dark:text-white">
            Funnels
          </h1>
          <p className="mt-0.5 text-sm text-gray-500 dark:text-gray-400">
            Track conversion rates through a series of steps
          </p>
        </div>
        <DateRangePicker value={currentRange} onChange={onDateChange} />
      </div>

      <FilterBar {...filterBar} />
      {deleteFailed && (
        <p role="alert" className="text-sm text-red-500">
          Failed to delete funnel.
        </p>
      )}

      {/* Funnel selector + actions */}
      {selected && (
        <div className="space-y-4">
          {/* Funnel tabs */}
          <div className="flex flex-wrap items-center gap-2">
            {funnels.map((f) => (
              <Link
                key={f.id}
                href={href(pathname, { funnelId: String(f.id) })}
                aria-current={f.id === selected.id ? "page" : undefined}
                className={cn(
                  "cursor-pointer rounded-lg border px-3 py-1.5 text-sm font-medium transition-all",
                  f.id === selected.id
                    ? "border-primary-500 bg-primary-50 text-primary-700 shadow-sm dark:border-primary-400 dark:bg-primary-500/10 dark:text-primary-300"
                    : "border-gray-200 bg-white text-gray-600 hover:border-gray-200 hover:bg-gray-50 dark:border-gray-700 dark:bg-gray-800 dark:text-gray-400 dark:hover:border-gray-600 dark:hover:bg-gray-700",
                )}
              >
                {f.name}
              </Link>
            ))}
            <Button
              variant="secondary"
              size="sm"
              onClick={() => setDialog("create")}
              disabled={!canEdit}
            >
              <svg
                className="mr-1 h-3.5 w-3.5"
                fill="none"
                viewBox="0 0 24 24"
                stroke="currentColor"
                strokeWidth={2}
              >
                <path
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  d="M12 4v16m8-8H4"
                />
              </svg>
              New Funnel
            </Button>
          </div>

          {/* Selected funnel title + actions */}
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2">
              <h2 className="text-lg font-semibold text-gray-900 dark:text-white">
                {selected.name}
              </h2>
              <span className="rounded-full bg-gray-100 px-2 py-0.5 text-xs text-gray-500 dark:bg-gray-800 dark:text-gray-400">
                {selected.steps.length} steps
              </span>
            </div>
            <div className="flex items-center gap-1">
              <button
                type="button"
                onClick={() => setDialog("edit")}
                disabled={!canEdit}
                className="inline-flex cursor-pointer items-center gap-1 rounded-md px-2 py-1 text-xs font-medium text-gray-500 transition-colors disabled:pointer-events-none disabled:opacity-50 hover:bg-gray-100 hover:text-primary-600 dark:text-gray-400 dark:hover:bg-gray-800 dark:hover:text-primary-400"
                title="Edit funnel"
              >
                <svg
                  className="h-3.5 w-3.5"
                  fill="none"
                  viewBox="0 0 24 24"
                  stroke="currentColor"
                  strokeWidth={1.5}
                >
                  <path
                    strokeLinecap="round"
                    strokeLinejoin="round"
                    d="m16.862 4.487 1.687-1.688a1.875 1.875 0 1 1 2.652 2.652L10.582 16.07a4.5 4.5 0 0 1-1.897 1.13L6 18l.8-2.685a4.5 4.5 0 0 1 1.13-1.897l8.932-8.931Zm0 0L19.5 7.125M18 14v4.75A2.25 2.25 0 0 1 15.75 21H5.25A2.25 2.25 0 0 1 3 18.75V8.25A2.25 2.25 0 0 1 5.25 6H10"
                  />
                </svg>
                Edit
              </button>
              <button
                type="button"
                onClick={handleDeleteFunnel}
                disabled={!canEdit}
                className="inline-flex cursor-pointer items-center gap-1 rounded-md px-2 py-1 text-xs font-medium text-gray-500 transition-colors disabled:pointer-events-none disabled:opacity-50 hover:bg-red-50 hover:text-red-600 dark:text-gray-400 dark:hover:bg-red-500/10 dark:hover:text-red-400"
                title="Delete funnel"
              >
                <svg
                  className="h-3.5 w-3.5"
                  fill="none"
                  viewBox="0 0 24 24"
                  stroke="currentColor"
                  strokeWidth={1.5}
                >
                  <path
                    strokeLinecap="round"
                    strokeLinejoin="round"
                    d="m14.74 9-.346 9m-4.788 0L9.26 9m9.968-3.21c.342.052.682.107 1.022.166m-1.022-.165L18.16 19.673a2.25 2.25 0 01-2.244 2.077H8.084a2.25 2.25 0 01-2.244-2.077L4.772 5.79m14.456 0a48.108 48.108 0 00-3.478-.397m-12 .562c.34-.059.68-.114 1.022-.165m0 0a48.11 48.11 0 013.478-.397m7.5 0v-.916c0-1.18-.91-2.164-2.09-2.201a51.964 51.964 0 00-3.32 0c-1.18.037-2.09 1.022-2.09 2.201v.916m7.5 0a48.667 48.667 0 00-7.5 0"
                  />
                </svg>
                Delete
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Funnel content */}
      <Card>
        <CardContent className="p-6">
          {selected && result ? (
            <FunnelChart
              data={result}
              journeysUrl={href(`/${websiteId}/visitors`, {
                funnelId: String(selected.id),
              })}
            />
          ) : (
            <div className="flex flex-col items-center justify-center py-16">
              <svg
                className="h-12 w-12 text-gray-300 dark:text-gray-600"
                fill="none"
                viewBox="0 0 24 24"
                stroke="currentColor"
                strokeWidth={1}
              >
                <path
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  d="M3 4a1 1 0 011-1h16a1 1 0 011 1v2.586a1 1 0 01-.293.707l-6.414 6.414a1 1 0 00-.293.707V17l-4 4v-6.586a1 1 0 00-.293-.707L3.293 7.293A1 1 0 013 6.586V4z"
                />
              </svg>
              <p className="mt-4 text-sm font-medium text-gray-500 dark:text-gray-400">
                No funnels yet
              </p>
              <p className="mt-1 text-xs text-gray-400 dark:text-gray-500">
                {!canEdit
                  ? "You have read-only access to funnels."
                  : "Create a funnel to track conversion through a series of steps"}
              </p>
              <Button
                variant="secondary"
                size="sm"
                className="mt-5"
                onClick={() => setDialog("create")}
                disabled={!canEdit}
              >
                Create Your First Funnel
              </Button>
            </div>
          )}
        </CardContent>
      </Card>

      {dialog && (
        <FunnelDialog
          publicId={websiteId}
          funnel={dialog === "edit" ? selected : undefined}
          onSaved={(id) => {
            setDialog(null);
            if (dialog === "create") {
              router.push(href(pathname, { funnelId: id }));
            } else {
              router.refresh();
            }
          }}
          onClose={() => setDialog(null)}
        />
      )}
    </div>
  );
}
