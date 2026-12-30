import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Button } from "@tidemeter/ui";
import type { SavedSegment } from "@/lib/segments";
import type { FilterBarProps } from "./filter-bar";

export function SavedSegments({
  websiteId,
  websiteUpdatedAt,
  segments,
  canEdit,
  filters,
  onFiltersChange,
}: FilterBarProps) {
  const router = useRouter();
  const [name, setName] = useState<string | null>(null);
  const [error, setError] = useState("");
  const [pending, startTransition] = useTransition();
  const active = segments.find(
    (segment) =>
      segment.filters.length === filters.length &&
      segment.filters.every(
        (filter, i) =>
          filter.property === filters[i].property &&
          filter.operator === filters[i].operator &&
          filter.value === filters[i].value,
      ),
  );
  const canSave = canEdit && filters.length > 0 && !active;

  function remove(segment: SavedSegment) {
    if (
      window.confirm(`Delete “${segment.name}” for everyone on this website?`)
    ) {
      save(segments.filter((s) => s !== segment));
    }
  }

  function save(savedSegments: SavedSegment[]) {
    setError("");
    startTransition(async () => {
      try {
        const response = await fetch(`/api/dashboard/websites/${websiteId}`, {
          method: "PATCH",
          credentials: "include",
          headers: {
            "Content-Type": "application/json",
            "If-Match": `"${websiteUpdatedAt}"`,
          },
          body: JSON.stringify({ savedSegments }),
        });
        if (response.status === 412) {
          setError(
            "Website settings changed. Review the refreshed segments and try again.",
          );
          router.refresh();
          return;
        }
        if (response.status === 400) {
          setError((await response.json()).error);
          return;
        }
        if (!response.ok) throw new Error();
        setName(null);
        router.refresh();
      } catch {
        setError("Could not save segments. Check your access and try again.");
      }
    });
  }

  return (
    <>
      {segments.length > 0 && (
        <select
          aria-label="Saved segments"
          className="h-8 max-w-full rounded-lg border border-gray-200 bg-white px-2 text-xs font-medium dark:border-gray-700 dark:bg-gray-900"
          disabled={pending}
          value={active?.name ?? ""}
          onChange={(event) => {
            const selected = segments.find(
              (s) => s.name === event.target.value,
            );
            if (selected) onFiltersChange(selected.filters);
            setName(null);
            setError("");
          }}
        >
          <option value="" disabled>
            Saved segments
          </option>
          {segments.map((segment) => (
            <option key={segment.name} value={segment.name}>
              {segment.name}
            </option>
          ))}
        </select>
      )}
      {canEdit && active && (
        <Button
          variant="ghost"
          size="sm"
          disabled={pending}
          onClick={() => remove(active)}
        >
          Delete segment
        </Button>
      )}
      {canSave && name === null && (
        <Button size="sm" variant="secondary" onClick={() => setName("")}>
          Save segment
        </Button>
      )}
      {canSave && name !== null && (
        <form
          className="flex flex-wrap items-center gap-1.5"
          onSubmit={(event) => {
            event.preventDefault();
            save([...segments, { name: name.trim(), filters }]);
          }}
        >
          <input
            aria-label="Segment name"
            placeholder="Segment name"
            className="h-8 rounded-lg border border-gray-200 px-2 text-sm dark:border-gray-700"
            maxLength={64}
            autoFocus
            value={name}
            onChange={(event) => setName(event.target.value)}
          />
          <Button
            type="submit"
            size="sm"
            loading={pending}
            disabled={!name.trim()}
          >
            Save for site
          </Button>
          <Button
            type="button"
            size="sm"
            variant="ghost"
            disabled={pending}
            onClick={() => {
              setName(null);
              setError("");
            }}
          >
            Cancel
          </Button>
        </form>
      )}
      {error && (
        <p role="alert" className="text-sm text-red-600 dark:text-red-400">
          {error}
        </p>
      )}
    </>
  );
}
