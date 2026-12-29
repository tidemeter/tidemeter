"use client";

import { useState, useTransition, type FormEvent } from "react";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import type { GoalDefinition, GoalOptions } from "@tidemeter/analytics";
import { Button, Card } from "@tidemeter/ui";
import { goalSchema } from "@/lib/goal";

export interface GoalPickerProps {
  websiteId: string;
  canEdit: boolean;
  primaryGoal: GoalDefinition | null;
  goal: GoalDefinition | null;
  options: GoalOptions;
}

const fieldClass =
  "h-9 min-w-0 rounded-lg border border-gray-300 bg-white px-3 text-sm focus:border-primary-500 focus:outline-primary-500 dark:border-gray-700 dark:bg-gray-900";

export function GoalPicker({
  websiteId,
  canEdit,
  primaryGoal,
  goal,
  options,
}: GoalPickerProps) {
  const router = useRouter();
  const pathname = usePathname();
  const search = useSearchParams();
  const [type, setType] = useState(goal?.type ?? "event");
  const [value, setValue] = useState(goal?.value ?? "");
  const [error, setError] = useState("");
  const [pending, startTransition] = useTransition();
  const isPrimary =
    goal && goal.type === primaryGoal?.type && goal.value === primaryGoal.value;
  const editing = type !== goal?.type || value !== goal?.value;
  const suggestions = type === "event" ? options.events : options.pages;

  function preview(event: FormEvent) {
    event.preventDefault();
    const parsed = goalSchema.safeParse({ type, value });
    if (!parsed.success) {
      setError(parsed.error.issues[0].message);
      return;
    }
    showGoal(parsed.data);
  }

  function showGoal(preview: GoalDefinition | null) {
    const params = new URLSearchParams(search);
    if (preview) {
      params.set("type", preview.type);
      params.set("value", preview.value);
    } else {
      params.delete("type");
      params.delete("value");
    }
    setError("");
    startTransition(() =>
      router.push(`${pathname}?${params}`, { scroll: false }),
    );
  }

  function savePrimary() {
    setError("");
    startTransition(async () => {
      try {
        const response = await fetch(`/api/dashboard/websites/${websiteId}`, {
          method: "PATCH",
          credentials: "include",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ primaryGoal: isPrimary ? null : goal }),
        });
        if (!response.ok) throw new Error();
        router.refresh();
      } catch {
        setError(
          "Could not save the primary goal. Check your access and try again.",
        );
      }
    });
  }

  return (
    <Card className="space-y-4 p-5">
      <div>
        <h2 className="text-base font-semibold">Goals</h2>
        <p className="mt-1 text-sm text-gray-500 dark:text-gray-400">
          Choose a recorded event or the exact path of a success page.
          Previewing a goal only changes your view.
        </p>
      </div>
      <form className="flex flex-col gap-2 sm:flex-row" onSubmit={preview}>
        <select
          aria-label="Goal type"
          className={fieldClass}
          value={type}
          onChange={(event) => {
            setType(event.target.value === "page" ? "page" : "event");
            setValue("");
            setError("");
          }}
        >
          <option value="event">Custom event</option>
          <option value="page">Success page</option>
        </select>
        <input
          aria-label={type === "event" ? "Event name" : "Page path"}
          list="goal-options"
          className={`${fieldClass} sm:flex-1`}
          placeholder={
            type === "event"
              ? "Select or type an event, e.g. signup"
              : "Select or type a path, e.g. /welcome"
          }
          required
          maxLength={type === "event" ? 255 : 2048}
          value={value}
          onFocus={(event) => event.target.select()}
          onChange={(event) => {
            setValue(event.target.value);
            setError("");
          }}
        />
        <datalist id="goal-options">
          {suggestions.map((option) => (
            <option key={option} value={option} />
          ))}
        </datalist>
        <Button type="submit" disabled={pending}>
          Preview
        </Button>
      </form>
      {type === "event" && !suggestions.length && (
        <p className="text-sm text-gray-500 dark:text-gray-400">
          No custom events recorded in this period. Try a success page or a
          wider date range.
        </p>
      )}
      {error && (
        <p role="alert" className="text-sm text-red-600 dark:text-red-400">
          {error}
        </p>
      )}
      {goal && (
        <div className="flex flex-wrap items-center gap-2 border-t border-gray-100 pt-4 text-sm dark:border-gray-800">
          <span className="font-medium">
            {goal.type === "event" ? "Event" : "Page"}
          </span>
          <code className="break-all">{goal.value}</code>
          {isPrimary && (
            <span className="rounded-full bg-primary-50 px-2 py-1 text-xs font-medium text-primary-700 dark:bg-primary-500/15 dark:text-primary-300">
              Primary goal
            </span>
          )}
          {primaryGoal && !isPrimary && (
            <Button
              variant="ghost"
              size="sm"
              disabled={pending}
              onClick={() => showGoal(null)}
            >
              View primary goal
            </Button>
          )}
          {canEdit && (
            <Button
              className="sm:ml-auto"
              size="sm"
              variant="secondary"
              disabled={pending || editing}
              onClick={savePrimary}
            >
              {isPrimary ? "Unpin goal" : "Set as primary goal"}
            </Button>
          )}
        </div>
      )}
    </Card>
  );
}
