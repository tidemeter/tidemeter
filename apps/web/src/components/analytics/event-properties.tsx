import { useState } from "react";
import type { GoalProperty } from "@tidemeter/analytics";
import { Card } from "@tidemeter/ui";

interface Props {
  baseline?: string;
  current: GoalProperty[];
  previous: GoalProperty[];
  completions: number;
  showPrevious: boolean;
}

export function EventProperties({
  baseline = "Previous",
  current,
  previous,
  completions,
  showPrevious,
}: Props) {
  const [selected, setSelected] = useState("");
  // Keep the selected key stable even if only one period recorded it.
  const names = new Set([...current, ...previous].map(({ name }) => name));
  const key = names.has(selected)
    ? selected
    : (current[0]?.name ?? previous[0]?.name);
  const property = (showPrevious ? previous : current).find(
    ({ name }) => name === key,
  );

  return (
    <Card className="overflow-hidden">
      <div className="flex flex-wrap items-center justify-between gap-3 p-5">
        <div>
          <h2 className="font-semibold">Event properties</h2>
          <p className="mt-1 text-sm text-gray-500 dark:text-gray-400">
            {showPrevious ? baseline : "Current"} period
            {key && (
              <>
                {" · "}
                {(property?.total ?? 0).toLocaleString("en-US")} of{" "}
                {completions.toLocaleString("en-US")}{" "}
                {completions === 1 ? "completion" : "completions"} with this
                property
              </>
            )}
          </p>
        </div>
        {key && (
          <select
            aria-label="Event property"
            className="h-9 max-w-full rounded-lg border border-gray-300 bg-white px-3 text-sm dark:border-gray-700 dark:bg-gray-900"
            value={key}
            onChange={(event) => setSelected(event.target.value)}
          >
            {[...names].map((name) => (
              <option key={name} value={name}>
                {name}
              </option>
            ))}
          </select>
        )}
      </div>
      {property ? (
        <PropertyValues property={property} />
      ) : (
        <p className="px-5 pb-5 text-sm text-gray-500 dark:text-gray-400">
          {key
            ? "No values for this property in the selected period."
            : "No allowed properties were recorded. Check your event data and the allowed properties in Website Settings."}
        </p>
      )}
    </Card>
  );
}

function PropertyValues({ property }: { property: GoalProperty }) {
  const { values, total } = property;
  const remaining =
    total - values.reduce((sum, row) => sum + row.completions, 0);
  const rows =
    remaining > 0
      ? [...values, { value: null, completions: remaining }]
      : values;

  return (
    <div className="overflow-x-auto">
      <table className="w-full text-right text-sm tabular-nums">
        <caption className="sr-only">Completions by {property.name}</caption>
        <thead className="bg-gray-50 text-xs text-gray-500 dark:bg-gray-800/60 dark:text-gray-400">
          <tr>
            <th scope="col" className="px-5 py-3 text-left">
              Value
            </th>
            <th scope="col" className="px-4 py-3">
              Completions
            </th>
            <th scope="col" className="px-5 py-3">
              Share
            </th>
          </tr>
        </thead>
        <tbody className="divide-y divide-gray-100 dark:divide-gray-800">
          {rows.map(({ value, completions }) => {
            const share = (completions / total) * 100;
            return (
              <tr key={value === null ? "other" : `value-${value}`}>
                <th
                  scope="row"
                  className="min-w-28 px-5 py-3 text-left font-medium break-all"
                >
                  {value === null
                    ? "Other (remaining values)"
                    : value || "(empty)"}
                </th>
                <td className="px-4 py-3">
                  {completions.toLocaleString("en-US")}
                </td>
                <td className="px-5 py-3">
                  <div className="flex items-center justify-end gap-3">
                    <div className="hidden h-1.5 w-32 overflow-hidden rounded-full bg-gray-100 sm:block dark:bg-gray-800">
                      <div
                        className="h-full rounded-full bg-primary-500"
                        style={{ width: `${share}%` }}
                      />
                    </div>
                    <span className="min-w-14">{share.toFixed(1)}%</span>
                  </div>
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}
