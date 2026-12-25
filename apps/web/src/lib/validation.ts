import { z } from "zod";

// PostgreSQL text and JSONB cannot store NUL or unpaired UTF-16 surrogates.
export const databaseText = z
  .string()
  .refine(
    (value) => !value.includes("\0") && !/\p{Surrogate}/u.test(value),
    "Text contains invalid characters.",
  );

// Payload uses positive PostgreSQL serial IDs. Public tracking IDs are strings.
export function isWebsiteRowId(value: unknown) {
  if (typeof value !== "string" && typeof value !== "number") return false;
  const id = Number(value);
  return /^\d+$/.test(String(value)) && id > 0 && id <= 2_147_483_647;
}
