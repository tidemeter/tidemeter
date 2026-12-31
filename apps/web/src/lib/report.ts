import { notFound } from "next/navigation";
import { z } from "zod";
import type { DateRange } from "@tidemeter/ui";
import type { WebsitePageAccess } from "./websites";
import { parseFilters } from "./utils/date";

export interface ReportParams {
  from?: string;
  to?: string;
  compareFrom?: string;
  compareTo?: string;
  label?: string;
  filters?: string;
}

const timestamp = z.union([z.iso.date(), z.iso.datetime({ offset: true })]);

function parseDate(value: string) {
  // Date alone silently rolls dates such as February 30 into the next month.
  return timestamp.safeParse(value).success ? new Date(value) : null;
}

// Missing pairs use the report default. Partial or invalid pairs are errors.
export function parseReportRange(from?: string | null, to?: string | null) {
  if (from == null && to == null) return undefined;
  const start = from && parseDate(from);
  const end = to && parseDate(to);
  return start && end && start <= end ? { from: start, to: end } : null;
}

function reportDateRange(params: ReportParams, days: number): DateRange {
  const { from, to, label, compareFrom, compareTo } = params;
  const comparison = parseReportRange(compareFrom, compareTo);
  const end = to === undefined ? new Date() : parseDate(to);
  if (!end || comparison === null) notFound();
  const start =
    from === undefined
      ? new Date(end.getTime() - days * 86400000)
      : parseDate(from);
  if (!start || !(start <= end)) notFound();
  const defaultLabel = from || to ? "Custom" : `Last ${days} days`;
  return {
    from: start,
    to: end,
    comparison,
    label: typeof label === "string" && label ? label : defaultLabel,
  };
}

export function reportProps(
  { website, publicId, canEdit }: WebsitePageAccess,
  params: ReportParams,
  days = 30,
) {
  return {
    websiteId: publicId,
    websiteName: website.name,
    websiteUpdatedAt: website.updatedAt,
    canEdit,
    segments: website.savedSegments ?? [],
    dateRange: reportDateRange(params, days),
    filters: parseFilters(
      new URLSearchParams({ filters: params.filters ?? "" }),
    ),
  };
}

export type ReportProps = ReturnType<typeof reportProps>;
