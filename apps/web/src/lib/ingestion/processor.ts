import type { BlockList } from "node:net";
import { UAParser } from "ua-parser-js";
import crypto from "crypto";
import { sanitizeUrl } from "@tidemeter/tracker/privacy";
import { eventBuffer } from "./buffer";
import { getAnalyticsRepository } from "@/lib/analytics";
import { lookupGeo } from "./geoip";
import {
  allowedProperties,
  getSessionSaltSecret,
  privacyRules,
  type PrivacyRules,
} from "./privacy";
import { normalizeIp, trafficExclusions } from "./ip";

let isExcluded: ReturnType<typeof trafficExclusions>;

export interface EventContext {
  url: string;
  name: string;
  ip: string;
  excludedIps?: BlockList;
  rules?: PrivacyRules;
  userAgent: string;
}

interface CollectPayload extends EventContext {
  websiteId: string;
  originHost: string;
  referrer: string;
  title: string;
  screen: string;
  language: string;
  data?: Record<string, string | number | boolean>;
  tracker?: boolean;
  userId?: string;
}

// Bot detection patterns
const BOT_PATTERNS =
  /bot|crawler|spider|crawling|headless|phantom|selenium|webdriver/i;

function isBot(userAgent: string): boolean {
  return BOT_PATTERNS.test(userAgent);
}

function hashVisitorId(
  websiteId: string,
  ip: string,
  userAgent: string,
  now: Date,
): string {
  const salt = `${getSessionSaltSecret()}-${now.toISOString().slice(0, 10)}`;
  return crypto
    .createHash("sha256")
    .update(`${websiteId}|${ip}|${userAgent}|${salt}`)
    .digest("hex")
    .substring(0, 16);
}

function parseDeviceType(deviceType: string | undefined): string {
  if (!deviceType) return "desktop";
  const lower = deviceType.toLowerCase();
  if (lower === "mobile") return "mobile";
  if (lower === "tablet") return "tablet";
  return "desktop";
}

// Masking and URL encoding can expand valid input beyond the storage limits.
// Drop oversized optional fields instead of storing partial URLs or labels.
function optionalField(value: string | null | undefined, limit: number) {
  return value && value.length <= limit && !value.includes("\0") ? value : "";
}

// Both paths make the same privacy decision. A test ends here, before GeoIP,
// visitor hashing, identity linking and the production event buffer.
export function inspectEvent(payload: EventContext) {
  isExcluded ??= trafficExclusions();
  const ip = normalizeIp(payload.ip);
  if (isExcluded(ip, payload.excludedIps)) return "excluded-ip";
  if (isBot(payload.userAgent)) return "bot";

  const rules = payload.rules ?? privacyRules();
  const url = sanitizeUrl(payload.url, rules);
  const page = new URL(url, "https://local.invalid");
  if (payload.name !== "identify" && (!url || page.pathname.length > 2048)) {
    return "invalid-url";
  }
  return { ip, page, rules, url };
}

export async function processEvent(payload: CollectPayload): Promise<void> {
  const inspected = inspectEvent(payload);
  if (typeof inspected === "string") return;
  const { ip, page, rules, url } = inspected;
  const identify = payload.name === "identify";
  const geo = identify ? null : await lookupGeo(ip);
  // Keep timestamping and enqueueing synchronous across a UTC day boundary.
  const now = new Date();
  const visitorId = hashVisitorId(
    payload.websiteId,
    ip,
    payload.userAgent,
    now,
  );
  if (geo) {
    const source = sanitizeUrl(payload.referrer, rules, true);
    const referrer = source ? new URL(source, "https://local.invalid") : null;
    const ua = new UAParser(payload.userAgent);
    const browser = ua.getBrowser();
    const os = ua.getOS();
    const customData = allowedProperties(payload.data, rules);

    eventBuffer.add({
      websiteId: payload.websiteId,
      visitorId,
      timestamp: now,
      eventName: payload.name || "pageview",
      urlPath: page.pathname,
      urlQuery: optionalField(page.search.slice(1), 2048),
      referrerPath: optionalField(referrer?.pathname, 2048),
      referrerDomain: source.startsWith("/")
        ? ""
        : optionalField(referrer?.hostname, 512),
      utmSource: optionalField(page.searchParams.get("utm_source"), 255),
      utmMedium: optionalField(page.searchParams.get("utm_medium"), 255),
      utmCampaign: optionalField(page.searchParams.get("utm_campaign"), 255),
      utmContent: optionalField(page.searchParams.get("utm_content"), 255),
      utmTerm: optionalField(page.searchParams.get("utm_term"), 255),
      country: optionalField(geo.country, 2),
      region: optionalField(geo.region, 128),
      city: optionalField(geo.city, 255),
      browser: optionalField(browser.name, 64),
      browserVersion: optionalField(browser.version, 32),
      os: optionalField(os.name, 64),
      osVersion: optionalField(os.version, 32),
      deviceType: parseDeviceType(ua.getDevice().type),
      screenSize: optionalField(payload.screen, 16),
      pageTitle: url === payload.url ? optionalField(payload.title, 512) : "",
      // Only the collector's Origin check establishes the page hostname.
      hostname: optionalField(payload.originHost, 512),
      tracker: payload.tracker === true,
      customData,
      excludedProperties:
        Object.keys(payload.data ?? {}).length -
        Object.keys(customData ?? {}).length,
    });
  }
  if (payload.userId) {
    try {
      const repo = await getAnalyticsRepository();
      await repo.linkVisitorIdentity(
        payload.websiteId,
        visitorId,
        payload.userId,
      );
    } catch {
      if (identify) throw new Error("Identity link failed");
      console.error("[processor] Failed to link visitor identity");
    }
  }
}
