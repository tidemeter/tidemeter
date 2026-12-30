import { usePathname, useRouter, useSearchParams } from "next/navigation";
import type { DateRange } from "@tidemeter/ui";
import type { StatsFilter } from "@tidemeter/analytics";
import type { ReportProps } from "@/lib/report";

// Only these parameters have the same meaning on every report for a site.
export function reportHref(
  path: string,
  search: Pick<URLSearchParams, "get">,
  extra: Record<string, string> = {},
) {
  const params = new URLSearchParams();
  for (const key of ["from", "to", "label", "filters"]) {
    const value = search.get(key);
    if (value) params.set(key, value);
  }
  for (const [key, value] of Object.entries(extra)) params.set(key, value);
  return params.size ? `${path}?${params}` : path;
}

export function useReport({
  websiteId,
  websiteUpdatedAt,
  dateRange: currentRange,
  filters,
  segments,
  canEdit,
}: ReportProps) {
  const router = useRouter();
  const pathname = usePathname();
  const search = useSearchParams();

  function reportParams(range: DateRange, nextFilters: StatsFilter[]) {
    const params = new URLSearchParams(search);
    params.set("from", range.from.toISOString());
    params.set("to", range.to.toISOString());
    params.set("label", range.label);
    if (nextFilters.length) params.set("filters", JSON.stringify(nextFilters));
    else params.delete("filters");
    return params;
  }

  function updateReport(range: DateRange, nextFilters: StatsFilter[]) {
    const params = reportParams(range, nextFilters);
    params.delete("page");
    router.push(`${pathname}?${params}`);
  }

  const params = reportParams(currentRange, filters);
  return {
    currentRange,
    params,
    onDateChange: (range: DateRange) => updateReport(range, filters),
    filterBar: {
      websiteId,
      websiteUpdatedAt,
      segments,
      canEdit,
      filters,
      onFiltersChange: (next: StatsFilter[]) =>
        updateReport(currentRange, next),
    },
    href: (path: string, extra?: Record<string, string>) =>
      reportHref(path, params, extra),
  };
}
