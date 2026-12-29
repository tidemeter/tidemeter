import type { BreakdownProperty, BreakdownResult } from "./types";

export interface BreakdownRow {
  value: string;
  visitors: number | string;
  pageviews: number | string;
}

export function buildBreakdown(
  property: BreakdownProperty,
  rows: BreakdownRow[],
): BreakdownResult {
  // A visitor can appear in more than one row. Shares use the displayed rows.
  const total = rows.reduce((sum, row) => sum + Number(row.visitors), 0);
  return {
    property,
    total,
    data: rows.map(({ value, visitors, pageviews }) => ({
      value,
      visitors: Number(visitors),
      pageviews: Number(pageviews),
      percentage: total ? Number(visitors) / total : 0,
    })),
  };
}
