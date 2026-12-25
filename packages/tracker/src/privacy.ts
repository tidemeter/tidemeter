export const defaultUrlRules = {
  excludedParams: [
    "auth",
    "authorization",
    "code",
    "passwd",
    "api_key",
    "key",
    "session",
    "session_id",
    "sid",
    "email",
    "jwt",
    "state",
  ],
  masks: ["/users/:id", "/accounts/:id"],
};

function paramName(name: string) {
  return name.toLowerCase().replace(/[-_\s\[\]]/g, "");
}

function applyMasks(path: string[], masks: string[]) {
  const original = path.map((segment) => {
    try {
      return decodeURIComponent(segment);
    } catch {
      // A literal percent sign in "50%off" should not discard the whole URL.
      return segment;
    }
  });
  for (const mask of masks) {
    const parts = mask.split("/");
    const matches = parts.every((part, i) => {
      const segment = original[i];
      if (part.startsWith(":")) return !!segment;
      // The tracker can already have replaced a literal, e.g. /users/me → /users/:id.
      return segment === ":id" || segment?.toLowerCase() === part.toLowerCase();
    });
    if (matches) {
      parts.forEach((part, i) => {
        if (part.startsWith(":")) path[i] = part;
      });
    }
  }
}

export function sanitizeUrl(
  value: string,
  rules = defaultUrlRules,
  referrer = false,
) {
  if (!value) return "";
  try {
    const relative = value.startsWith("/");
    const url = new URL(relative ? "https://local.invalid" + value : value);
    if (url.protocol !== "http:" && url.protocol !== "https:") return "";

    // A template masks a prefix, so /users/:id also protects /users/123/edit.
    const path = url.pathname.replace(/\/{2,}/g, "/").split("/");
    // Match configured rules against the same masked path the tracker sends.
    applyMasks(path, defaultUrlRules.masks);
    if (rules !== defaultUrlRules && rules.masks.length) {
      applyMasks(path, rules.masks);
    }

    if (referrer || rules.excludedParams.includes("*")) {
      url.search = "";
    } else if (url.search) {
      const excluded = new Set(rules.excludedParams.map(paramName));
      const isSensitive = (key: string) => {
        const name = paramName(key);
        return (
          excluded.has(name) ||
          /(?:token|secret|password|signature)$/.test(name)
        );
      };
      // Check the whole key and each part of contact[email] or contact.email.
      for (const key of new Set(url.searchParams.keys())) {
        if (isSensitive(key) || key.split(/[.[\]]/).some(isSensitive)) {
          url.searchParams.delete(key);
        }
      }
    }
    return (relative ? "" : url.origin) + path.join("/") + url.search;
  } catch {
    return "";
  }
}
