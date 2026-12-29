import { z } from "zod";
import { databaseText } from "./validation";

export const goalSchema = z.discriminatedUnion("type", [
  z.strictObject({
    type: z.literal("event"),
    value: databaseText.max(255).refine(
      (name) => name.trim() !== "" && name !== "pageview" && name !== "identify",
      "Enter a custom event name.",
    ),
  }),
  z.strictObject({
    type: z.literal("page"),
    value: databaseText
      .max(2048)
      .regex(
        /^\/(?!\/)[^?#\\\s]*$/,
        "Enter a page path without a query or fragment.",
      ),
  }),
]);
