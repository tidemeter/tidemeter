import { z } from "zod";
import type { StatsFilter } from "@tidemeter/analytics";
import { isBreakdownProperty } from "./utils/date";
import { databaseText } from "./validation";

const filter: z.ZodType<StatsFilter> = z.strictObject({
  property: z.string().refine(isBreakdownProperty, "Unknown filter property."),
  operator: z.enum(["eq", "neq", "contains"]),
  value: databaseText.max(2048).refine((value) => value.trim() !== ""),
});

const segment = z.strictObject({
  name: databaseText.trim().min(1, "Enter a segment name.").max(64),
  filters: z
    .array(filter)
    .min(1)
    .max(10, "A segment can have up to 10 filters."),
});

export type SavedSegment = z.infer<typeof segment>;

export const savedSegmentsSchema = z
  .array(segment)
  .max(25, "A website can have up to 25 saved segments.")
  .refine((segments) => {
    const names = segments.map(({ name }) => name.toLowerCase());
    return new Set(names).size === names.length;
  }, "Choose a different name. This segment already exists.")
  .refine((segments) => {
    // The dashboard identifies the active segment by its ordered filters.
    const filters = segments.map((segment) => JSON.stringify(segment.filters));
    return new Set(filters).size === filters.length;
  }, "A segment already uses these filters.");
