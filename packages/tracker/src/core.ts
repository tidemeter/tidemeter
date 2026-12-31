/**
 * TideMeter — Core tracking logic (testable module)
 */

import { defaultUrlRules, sanitizeUrl } from "./privacy";

export interface TrackPayload {
  tracker: true;
  websiteId: string;
  url: string;
  referrer: string;
  title: string;
  screen: string;
  language: string;
  name: string;
  data?: Record<string, string | number | boolean>;
  userId?: string;
}

interface TestPayload {
  websiteId: string;
  testId: string;
  url: string;
  name: string;
  keys: string[];
}

export interface TrackerConfig {
  websiteId: string;
  hostUrl: string;
  autoTrack: boolean;
  trackOutbound: boolean;
  respectDnt: boolean;
  allowedDomains?: string[];
}

export function parseConfig(script: HTMLScriptElement): TrackerConfig | null {
  const { dataset } = script;
  if (!dataset.websiteId) {
    console.warn("[TideMeter] Missing data-website-id attribute");
    return null;
  }

  return {
    websiteId: dataset.websiteId,
    hostUrl: dataset.hostUrl || script.src.replace(/\/t\.js(?:[?#].*)?$/, ""),
    autoTrack: dataset.autoTrack !== "false",
    trackOutbound: dataset.trackOutbound === "true",
    respectDnt: dataset.respectDnt !== "false",
    allowedDomains: dataset.domains
      ?.split(",")
      .map((domain) => domain.trim().toLowerCase()),
  };
}

export function shouldBlock(
  config: TrackerConfig,
  nav: Navigator,
  hostname: string,
): boolean {
  // Respect Do-Not-Track
  if (config.respectDnt && nav.doNotTrack === "1") return true;

  // Domain check
  const domains = config.allowedDomains;
  if (domains?.length && !domains.includes(hostname)) return true;

  return !!nav.webdriver;
}

// Only null means live traffic. A broken test link must never create a visit.
export function getTestId(key: string): string | null {
  const marked =
    location.hash.startsWith("#tm-test=") ||
    new URLSearchParams(location.search).get("tm_test") === "1";
  if (marked) {
    const id = location.hash.match(/^#tm-test=([\w-]{32})$/)?.[1] ?? "";
    saveTestId(key, id);
    return id;
  }
  try {
    return sessionStorage.getItem(key);
  } catch {
    return null;
  }
}

export function saveTestId(key: string, id: string) {
  try {
    sessionStorage.setItem(key, id);
  } catch {
    // Storage can be blocked. Honor the marker on this page regardless.
  }
}

// Query filtering can expand the URL when the remaining values are re-encoded.
export function trackingUrl(value: string, referrer = false) {
  const url = sanitizeUrl(value, defaultUrlRules, referrer);
  if (url.length <= 2048) return url;
  const path = url.split("?")[0];
  return path.length <= 2048 ? path : "";
}

export function buildPayload(
  websiteId: string,
  currentUrl: string,
  currentReferrer: string,
  name: string,
  data?: Record<string, string | number | boolean>,
  userId?: string,
): TrackPayload {
  // Website-specific rules run on the collector without a settings request.
  const url = trackingUrl(currentUrl);
  return {
    tracker: true,
    websiteId,
    url,
    referrer: trackingUrl(currentReferrer, true),
    title: url === currentUrl ? document.title : "",
    screen: `${screen.width}x${screen.height}`,
    language: navigator.language,
    name,
    ...(data && Object.keys(data).length > 0 ? { data } : {}),
    ...(userId ? { userId } : {}),
  };
}

export function sendPayload(
  endpoint: string,
  payload: TrackPayload | TestPayload,
) {
  const body = new Blob([JSON.stringify(payload)], { type: "application/json" });
  // Beacons can include cookies and the unmasked page URL in HTTP headers.
  if ("tracker" in payload && navigator.sendBeacon) {
    navigator.sendBeacon(endpoint, body);
    return;
  }
  return fetch(endpoint, {
    method: "POST",
    body,
    keepalive: true,
    credentials: "omit",
    referrerPolicy: "no-referrer",
  }).catch(() => {});
}
