/**
 * TideMeter — Core tracking logic (testable module)
 */

import { defaultUrlRules, sanitizeUrl } from "./privacy";

export interface TrackPayload {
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

export interface TrackerConfig {
  websiteId: string;
  hostUrl: string;
  autoTrack: boolean;
  trackOutbound: boolean;
  respectDnt: boolean;
  allowedDomains?: string[];
}

export function parseConfig(script: HTMLScriptElement): TrackerConfig | null {
  const websiteId = script.getAttribute("data-website-id");
  const hostUrl =
    script.getAttribute("data-host-url") || script.src.replace(/\/t\.js$/, "");
  const autoTrack = script.getAttribute("data-auto-track") !== "false";
  const trackOutbound = script.getAttribute("data-track-outbound") === "true";
  const respectDnt = script.getAttribute("data-respect-dnt") !== "false";
  const allowedDomains = script
    .getAttribute("data-domains")
    ?.split(",")
    .map((domain) => domain.trim().toLowerCase());

  if (!websiteId) {
    console.warn("[TideMeter] Missing data-website-id attribute");
    return null;
  }

  return {
    websiteId,
    hostUrl,
    autoTrack,
    trackOutbound,
    respectDnt,
    allowedDomains,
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
  if (config.allowedDomains && config.allowedDomains.length > 0) {
    if (!config.allowedDomains.includes(hostname)) return true;
  }

  // Bot detection
  if (nav.webdriver) return true;

  return false;
}

// Query filtering can expand the URL when the remaining values are re-encoded.
function trackingUrl(value: string, referrer = false) {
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

export function sendPayload(endpoint: string, payload: TrackPayload): void {
  const body = JSON.stringify(payload);
  if (navigator.sendBeacon) {
    navigator.sendBeacon(
      endpoint,
      new Blob([body], { type: "application/json" }),
    );
  } else {
    fetch(endpoint, {
      method: "POST",
      body,
      headers: { "Content-Type": "application/json" },
      keepalive: true,
    }).catch(() => {});
  }
}
