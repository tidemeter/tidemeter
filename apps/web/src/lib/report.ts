import { notFound } from "next/navigation";
import type { WebsitePageAccess } from "./websites";
import { parseFilters } from "./utils/date";

export interface ReportParams {
  from?: string;
  to?: string;
  label?: string;
  filters?: string;
}

function reportDateRange({ from, to, label }: ReportParams, days: number) {
  const end = to ? new Date(to) : new Date();
  const start = from
    ? new Date(from)
    : new Date(end.getTime() - days * 86400000);
  if (!(start <= end)) notFound();
  const defaultLabel = from || to ? "Custom" : `Last ${days} days`;
  return {
    from: start,
    to: end,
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
