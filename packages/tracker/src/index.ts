import {
  type TrackPayload,
  parseConfig,
  shouldBlock,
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
  const endpoint = `${hostUrl}/api/collect`;
  const pageUrl = () => location.pathname + location.search;
  let currentUrl = pageUrl();
  let currentReferrer = document.referrer;
  let knownUserId: string | undefined;

  function track(name?: string, data?: TrackPayload["data"]): void {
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
    if (!userId) return;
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
    const originalPushState = history.pushState;
    const originalReplaceState = history.replaceState;

    history.pushState = function (...args) {
      originalPushState.apply(this, args);
      handleNavigation();
    };

    history.replaceState = function (...args) {
      originalReplaceState.apply(this, args);
      handleNavigation();
    };

    window.addEventListener("popstate", handleNavigation);
  }

  Object.assign(window, { tidemeter: { track, identify } });
})();
