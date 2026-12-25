import type { PrivacyRules } from "./ingestion/privacy";
import type { BlockList } from "node:net";

/**
 * Shared, in-process cache of resolved websites for the high-traffic collect
 * endpoint. Kept in its own module so the Websites collection hooks can
 * invalidate it when a website changes (e.g. domain edit or deactivation).
 *
 * NOTE: this cache is per-process. `invalidateWebsiteCache()` only clears the
 * cache of the process that handled the write, so in a multi-replica
 * deployment other replicas can keep serving a stale domain/active flag until
 * their own entry expires (up to `TTL`). If immediate cross-node propagation
 * becomes a requirement, move invalidation to a shared channel (e.g. Redis
 * pub/sub) or lower the TTL.
 */
type Website = {
  id: string;
  domain: string;
  excludedIps: BlockList;
  rules: PrivacyRules;
};

const cache = new Map<string, { timestamp: number; website: Website }>();
const TTL = 5 * 60 * 1000;

export function getCachedWebsite(key: string) {
  const entry = cache.get(key);
  return entry && Date.now() - entry.timestamp < TTL ? entry.website : null;
}

export function setCachedWebsite(key: string, website: Website) {
  cache.set(key, { timestamp: Date.now(), website });
}

/** Drop all cached entries. Called from the Websites afterChange/afterDelete hooks. */
export function invalidateWebsiteCache(): void {
  cache.clear();
}
