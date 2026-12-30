import type { TrackerConfig, TrackPayload } from "./core";

type Track = (name: string, data?: TrackPayload["data"]) => void;

export function isInteractionName(name: string): boolean {
  return (
    /^[a-zA-Z][\w.-]{0,254}$/.test(name) &&
    !["pageview", "identify", "outbound_click"].includes(name)
  );
}

export function isPropertyKey(key: string): boolean {
  return /^[a-z][a-z0-9_-]{0,63}$/.test(key);
}

export function isPropertyValue(value: string): boolean {
  return (
    value.length <= 1024 && !!value.trim() && !/[\0\p{Surrogate}]/u.test(value)
  );
}

// Read only explicit properties on the element that owns the event.
function trackElement(element: Element, name: string, track: Track) {
  const prefix = "data-tm-prop-";
  const properties: [string, string][] = [];
  for (const attribute of element.attributes) {
    if (!attribute.name.startsWith(prefix)) continue;
    const key = attribute.name.slice(prefix.length);
    if (!isPropertyKey(key) || !isPropertyValue(attribute.value)) continue;
    properties.push([key, attribute.value]);
    if (properties.length === 32) break;
  }
  if (properties.length) track(name, Object.fromEntries(properties));
  else track(name);
}

export function trackClick(
  target: EventTarget | null,
  config: TrackerConfig,
  track: Track,
) {
  if (!(target instanceof Element)) return;

  // A named click takes precedence over automatic outbound tracking.
  const element = target.closest("[data-tm-click]");
  const name = element?.getAttribute("data-tm-click")?.trim();
  if (element && name && isInteractionName(name)) {
    trackElement(element, name, track);
    return;
  }

  if (!config.trackOutbound) return;
  const link = target.closest("a[href]");
  if (!(link instanceof HTMLAnchorElement)) return;
  const { protocol, hostname } = link;
  if (
    (protocol === "https:" || protocol === "http:") &&
    hostname &&
    hostname !== location.hostname &&
    !config.allowedDomains?.includes(hostname)
  ) {
    track("outbound_click", { destination_domain: hostname });
  }
}

const viewSelector = "[data-tm-view]";

function viewOption(
  element: Element,
  attribute: string,
  max: number,
  fallback: number,
) {
  const value = element.getAttribute(attribute)?.trim();
  if (!value || !/^\d+$/.test(value)) return fallback;
  const number = Number(value);
  return number > 0 && number <= max ? number : fallback;
}

export function observeViews(track: Track) {
  if (typeof IntersectionObserver === "undefined") return;

  // IntersectionObserver thresholds are fixed at creation time.
  const observers = new Map<number, IntersectionObserver>();
  const timers = new Map<Element, number>();
  let viewed = new WeakSet<Element>();

  function cancelTimer(element: Element) {
    window.clearTimeout(timers.get(element));
    timers.delete(element);
  }

  const onIntersection: IntersectionObserverCallback = (entries, observer) => {
    for (const { target, intersectionRatio, intersectionRect } of entries) {
      // A zero-size element inside the viewport can have a ratio of 1.
      if (
        !target.isConnected ||
        intersectionRatio < observer.thresholds[0] ||
        !intersectionRect.width ||
        !intersectionRect.height
      ) {
        cancelTimer(target);
        continue;
      }
      if (viewed.has(target) || timers.has(target)) continue;

      const name = target.getAttribute("data-tm-view")?.trim();
      if (!name || !isInteractionName(name)) continue;
      // Larger delays overflow the browser's signed 32-bit timer.
      const delay = viewOption(target, "data-tm-view-ms", 2_147_483_647, 0);
      const record = () => {
        observer.unobserve(target);
        viewed.add(target);
        trackElement(target, name, track);
      };

      if (!delay) {
        record();
        continue;
      }
      const timer = window.setTimeout(() => {
        timers.delete(target);
        if (!target.isConnected || document.hidden) return;
        if (target.getAttribute("data-tm-view")?.trim() === name) record();
      }, delay);
      timers.set(target, timer);
    }
  };

  function observe(element: Element) {
    if (viewed.has(element)) return;
    const threshold = viewOption(element, "data-tm-view-percent", 100, 1) / 100;
    let observer = observers.get(threshold);
    if (!observer) {
      observer = new IntersectionObserver(onIntersection, { threshold });
      observers.set(threshold, observer);
    }
    observer.observe(element);
  }

  // Check only changed subtrees so late-rendered sections work in SPAs.
  const mutations = new MutationObserver((changes) => {
    for (const target of timers.keys()) {
      if (!target.isConnected) cancelTimer(target);
    }
    for (const change of changes) {
      for (const node of change.addedNodes) {
        if (!(node instanceof Element) || !node.isConnected) continue;
        if (node.matches(viewSelector)) observe(node);
        if (node.childElementCount) {
          node.querySelectorAll(viewSelector).forEach(observe);
        }
      }
    }
  });

  function refresh() {
    mutations.disconnect();
    for (const target of timers.keys()) cancelTimer(target);
    for (const observer of observers.values()) {
      observer.disconnect();
      observer.takeRecords();
    }
    // Pause all views in background tabs, including those with no delay.
    if (document.hidden) return;
    mutations.observe(document, { childList: true, subtree: true });
    document.querySelectorAll(viewSelector).forEach(observe);
  }

  document.addEventListener("visibilitychange", refresh);
  refresh();
  return () => {
    viewed = new WeakSet();
    refresh();
  };
}
