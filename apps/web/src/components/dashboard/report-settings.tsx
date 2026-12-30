"use client";

import { useState, type FormEvent } from "react";
import type { GoalDefinition, GoalOptions } from "@tidemeter/analytics";
import {
  Button,
  Card,
  CardContent,
  CardHeader,
  CardTitle,
} from "@tidemeter/ui";
import type { ReportSettings } from "@/lib/reports/settings";

interface Props {
  publicId: string;
  initial: ReportSettings;
  isDemo: boolean;
}

const fieldClass =
  "h-9 min-w-0 rounded-lg border border-gray-200 px-3 dark:border-gray-700 dark:bg-gray-800";

export function ReportSettingsForm({ publicId, initial, isDemo }: Props) {
  const [settings, setSettings] = useState(initial);
  const [options, setOptions] = useState<GoalOptions>();
  const [saving, setSaving] = useState(false);
  const [status, setStatus] = useState("");
  const { weekly, goals } = settings;

  function change(next: Partial<ReportSettings>) {
    setSettings({ ...settings, ...next });
    setStatus("");
  }

  function editGoal(index: number, next: GoalDefinition) {
    change({ goals: goals.map((goal, i) => (index === i ? next : goal)) });
  }

  async function suggestGoals() {
    if (options || isDemo) return;
    try {
      const response = await fetch(`/api/stats/${publicId}/goals?period=30d`, {
        credentials: "include",
      });
      if (response.ok) setOptions(await response.json());
    } catch {
      // Manual entry still works when suggestions are unavailable.
    }
  }

  async function save(event: FormEvent) {
    event.preventDefault();
    if (isDemo || saving) return;
    setSaving(true);
    setStatus("");
    try {
      const response = await fetch(
        `/api/dashboard/websites/${publicId}/reports`,
        {
          method: "PUT",
          credentials: "include",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(settings),
        },
      );
      const result = await response.json();
      if (!response.ok) {
        setStatus(result.error ?? "Could not save your reports.");
        return;
      }
      setSettings(result);
      setStatus("Report preferences saved.");
    } catch {
      setStatus("Could not save your reports. Please try again.");
    } finally {
      setSaving(false);
    }
  }

  return (
    <Card>
      <CardHeader>
        <CardTitle>Reports</CardTitle>
      </CardHeader>
      <CardContent className="text-sm">
        <p className="mb-4 text-gray-500 dark:text-gray-400">
          {isDemo
            ? "Example only. The demo sends no email."
            : "Reports go to your account email. Turn off the weekly report and remove all goals to unsubscribe from this website."}
        </p>
        <form onSubmit={save}>
          <fieldset disabled={isDemo || saving} className="space-y-4">
            <div>
              <label className="flex items-center gap-2 font-medium">
                <input
                  type="checkbox"
                  checked={weekly}
                  onChange={(event) => change({ weekly: event.target.checked })}
                />
                Weekly email report
              </label>
              <p className="mt-1 text-gray-500 dark:text-gray-400">
                Every Monday at 08:00 UTC, compare last week’s traffic, sources
                and primary goal (if set) with the week before.
              </p>
            </div>
            <div className="border-t border-gray-200 pt-4 dark:border-gray-800">
              <h3 className="font-medium">Goal notifications</h3>
              <p className="mt-1 text-gray-500 dark:text-gray-400">
                Choose up to five events or exact success page paths. We group
                new completions into one email about every five minutes.
              </p>
            </div>
            {goals.map((goal, index) => {
              const isEvent = goal.type === "event";
              const suggestions = isEvent ? options?.events : options?.pages;
              const list = `report-goal-${index}`;
              return (
                <div key={index} className="flex flex-col gap-2 sm:flex-row">
                  <select
                    className={fieldClass}
                    aria-label={`Goal ${index + 1} type`}
                    value={goal.type}
                    onChange={(event) =>
                      editGoal(index, {
                        type: event.target.value === "page" ? "page" : "event",
                        value: "",
                      })
                    }
                  >
                    <option value="event">Custom event</option>
                    <option value="page">Success page</option>
                  </select>
                  <input
                    className={`${fieldClass} sm:flex-1`}
                    aria-label={`Goal ${index + 1} ${isEvent ? "event name" : "page path"}`}
                    list={list}
                    required
                    maxLength={isEvent ? 255 : 2048}
                    placeholder={isEvent ? "signup" : "/welcome"}
                    value={goal.value}
                    onFocus={suggestGoals}
                    onChange={(event) =>
                      editGoal(index, { ...goal, value: event.target.value })
                    }
                  />
                  <datalist id={list}>
                    {suggestions?.map((value) => (
                      <option key={value} value={value} />
                    ))}
                  </datalist>
                  <Button
                    type="button"
                    variant="ghost"
                    aria-label={`Remove goal ${index + 1}`}
                    onClick={() =>
                      change({ goals: goals.filter((_, i) => i !== index) })
                    }
                  >
                    Remove
                  </Button>
                </div>
              );
            })}
            <div className="flex flex-wrap items-center justify-between gap-2">
              <Button
                type="button"
                variant="secondary"
                disabled={goals.length >= 5}
                onClick={() =>
                  change({ goals: [...goals, { type: "event", value: "" }] })
                }
              >
                Add goal
              </Button>
              <Button type="submit" loading={saving}>
                Save reports
              </Button>
            </div>
          </fieldset>
          {status && (
            <p role="status" className="mt-3">
              {status}
            </p>
          )}
        </form>
      </CardContent>
    </Card>
  );
}
