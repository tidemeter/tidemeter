import {
  type TrackPayload,
  parseConfig,
  shouldBlock,
  getTestId,
  saveTestId,
  trackingUrl,
  buildPayload,
  sendPayload,
} from "./core";
import { observeViews, trackClick } from "./interactions";

(function () {
  const script = document.currentScript as HTMLScriptElement | null;
  if (!script) return;

  const config = parseConfig(script);
  if (!config || shouldBlock(config, navigator, location.hostname)) return;

  const { websiteId, hostUrl } = config;
  const testKey = `tm-test:${websiteId}`;
  let testId = getTestId(testKey);
  if (testId === "") return;
  const endpoint = `${hostUrl}/api/collect`;
  const pageUrl = () => location.pathname + location.search;
  let currentUrl = pageUrl();
  let currentReferrer = document.referrer;
  let knownUserId: string | undefined;

  function track(name?: string, data?: TrackPayload["data"]): void {
    if (testId !== null) {
      if (!testId || name === "identify") return;
      sendPayload(`${endpoint}/test`, {
        websiteId,
        testId,
        url: trackingUrl(location.pathname),
        name: name ?? "pageview",
        keys: Object.keys(data ?? {}),
      })?.then((response) => {
        if (response?.status === 404) {
          // Keep this tab isolated after Stop or expiry, including on reload.
          testId = "";
          saveTestId(testKey, testId);
        }
      });
      return;
    }

    sendPayload(
      endpoint,
      buildPayload(
        websiteId,
        pageUrl(),
        currentReferrer,
        name || "pageview",
        name ? data : undefined,
        knownUserId,
      ),
    );
  }

  function identify(userId: string): void {
    if (!userId || testId !== null) return;
    knownUserId = userId;
    track("identify");
  }

  // Capture before client-side routers change the page URL.
  document.addEventListener(
    "click",
    (event) => trackClick(event.target, config, track),
    true,
  );
  const resetViews = observeViews(track);

  function handleNavigation(): void {
    const newUrl = pageUrl();
    if (newUrl === currentUrl) return;
    currentReferrer = currentUrl;
    currentUrl = newUrl;
    track();
    resetViews?.();
  }

  if (config.autoTrack) {
    track();

    // Intercept pushState / replaceState for SPA support
    for (const method of ["pushState", "replaceState"] as const) {
      const original = history[method];
      history[method] = function (...args) {
        original.apply(this, args);
        handleNavigation();
      };
    }

    window.addEventListener("popstate", handleNavigation);
  } else if (testId) {
    // Detect the script even when automatic pageviews are turned off.
    track("");
  }

  Object.assign(window, { tidemeter: { track, identify } });
})();
