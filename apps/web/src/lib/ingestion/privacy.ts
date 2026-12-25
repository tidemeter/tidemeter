import { defaultUrlRules } from "@tidemeter/tracker/privacy";
import type { Website } from "@/payload-types";

export type PrivacyRules = typeof defaultUrlRules & { properties: string[] };

export function getSessionSaltSecret() {
  const secret = process.env.SESSION_SALT_SECRET;
  if (secret?.trim()) return secret;
  if (process.env.NODE_ENV === "production") {
    throw new Error("SESSION_SALT_SECRET must be set in production");
  }
  return "dev-only-insecure-salt";
}

export function list(value?: string | null) {
  const entries = (value ?? "")
    .split(/[,\n]/)
    .map((item) => item.trim())
    .filter(Boolean);
  return [...new Set(entries)];
}

export function validMask(mask: string) {
  return mask.includes("/:") && /^(?:\/(?:[\w.-]+|:[\w-]+))+$/.test(mask);
}

type WebsiteRules = Pick<
  Website,
  "excludedQueryParams" | "urlMasks" | "allowedEventProperties"
>;

export function privacyRules(site: WebsiteRules = {}): PrivacyRules {
  const masks = [...list(process.env.URL_MASKS), ...list(site.urlMasks)];
  if (!masks.every(validMask)) {
    throw new Error("URL_MASKS must contain paths such as /orders/:id");
  }
  return {
    excludedParams: [
      ...defaultUrlRules.excludedParams,
      ...list(process.env.EXCLUDED_QUERY_PARAMS),
      ...list(site.excludedQueryParams),
    ],
    masks,
    // An empty website list drops every property. Only null inherits the server list.
    properties: list(
      site.allowedEventProperties ?? process.env.ALLOWED_EVENT_PROPERTIES,
    ),
  };
}

export function allowedProperties(
  data: Record<string, string | number | boolean> | undefined,
  rules: PrivacyRules,
) {
  if (!data) return;
  const entries = Object.entries(data).filter(
    ([key, value]) =>
      rules.properties.includes(key) &&
      ["string", "number", "boolean"].includes(typeof value),
  );
  return entries.length ? Object.fromEntries(entries) : undefined;
}
