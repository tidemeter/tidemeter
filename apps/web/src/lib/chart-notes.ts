import { z } from "zod";
import { databaseText } from "./validation";

const note = z.strictObject({
  date: z.iso.date("Enter a valid calendar date."),
  text: databaseText
    .trim()
    .min(1, "Enter a note.")
    .max(200, "Keep the note to 200 characters or fewer."),
});

export type ChartNote = z.infer<typeof note>;

export const chartNotesSchema = z
  .array(note)
  .max(100, "A website can have up to 100 chart notes.")
  .refine((notes) => {
    const keys = notes.map(({ date, text }) => `${date}:${text}`);
    return new Set(keys).size === notes.length;
  }, "This note already exists on that date.");
