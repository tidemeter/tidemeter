import type { BlockList } from "node:net";
import { UAParser } from "ua-parser-js";
import crypto from "crypto";
import { sanitizeUrl } from "@tidemeter/tracker/privacy";
import type { PageEvent } from "@tidemeter/analytics";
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

interface CollectPayload {
  websiteId: string;
  url: string;
  referrer: string;
  title: string;
  screen: string;
  language: string;
  name: string;
  data?: Record<string, string | number | boolean>;
  userId?: string;
  ip: string;
  excludedIps?: BlockList;
  rules?: PrivacyRules;
  userAgent: string;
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

function hashSessionId(visitorId: string, timestamp: Date): string {
  // Session window: round to 30-minute blocks
  const block = Math.floor(timestamp.getTime() / (30 * 60 * 1000));
  return crypto
    .createHash("sha256")
    .update(`${visitorId}|${block}`)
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

export async function processEvent(payload: CollectPayload): Promise<void> {
  isExcluded ??= trafficExclusions();
  const ip = normalizeIp(payload.ip);
  if (isExcluded(ip, payload.excludedIps) || isBot(payload.userAgent)) return;

  const rules = payload.rules ?? privacyRules();
  const identify = payload.name === "identify";
  const url = sanitizeUrl(payload.url, rules);
  const page = new URL(url, "https://local.invalid");
  if (!identify && (!url || page.pathname.length > 2048)) return;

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

    const event: PageEvent = {
      websiteId: payload.websiteId,
      sessionId: hashSessionId(visitorId, now),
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
      hostname: url.startsWith("/") ? "" : optionalField(page.hostname, 512),
      customData: allowedProperties(payload.data, rules),
    };
    eventBuffer.add(event);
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
      console.error("[processor] Failed to link visitor identity");
    }
  }
}
