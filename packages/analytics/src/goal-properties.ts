import type { GoalProperty } from "./types";

export type GoalPropertyRow = {
  name: string;
  value: string;
  completions: number | string;
  total: number | string;
};

// Both queries sort by property name, then by the most frequent values.
export function buildGoalProperties(rows: GoalPropertyRow[]): GoalProperty[] {
  const properties: GoalProperty[] = [];
  for (const { name, value, completions, total } of rows) {
    let property = properties.at(-1);
    if (property?.name !== name) {
      property = { name, total: Number(total), values: [] };
      properties.push(property);
    }
    property.values.push({ value, completions: Number(completions) });
  }
  return properties;
}
