import { afterEach, describe, expect, it, vi } from "vitest";
import type { TrackerConfig } from "../core";
import { isInteractionName, observeViews, trackClick } from "../interactions";

const config: TrackerConfig = {
  websiteId: "site",
  hostUrl: "https://analytics.example.com",
  autoTrack: true,
  trackOutbound: false,
  respectDnt: true,
};

it("accepts static labels and rejects reserved names and unsafe attributes", () => {
  expect(isInteractionName("CTA.start_trial-1")).toBe(true);
  expect(isInteractionName("a".repeat(255))).toBe(true);
  for (const name of [
    "",
    "pageview",
    "identify",
    "outbound_click",
    'a" onclick="b',
    "a".repeat(256),
  ]) {
    expect(isInteractionName(name)).toBe(false);
  }
});

describe("clicks", () => {
  it("uses the nearest named element without also reporting an outbound click", () => {
    const link = document.createElement("a");
    link.href = "https://example.org";
    link.dataset.tmClick = "outer";
    link.innerHTML = '<span data-tm-click=" signup_click "><svg></svg></span>';
    const track = vi.fn();
    trackClick(
      link.querySelector("svg"),
      { ...config, trackOutbound: true },
      track,
    );
    expect(track.mock.calls).toEqual([["signup_click"]]);
  });

  it("ignores unmarked clicks, reserved names and outbound links by default", () => {
    const track = vi.fn();
    const link = document.createElement("a");
    link.href = "https://example.org";
    trackClick(link, config, track);
    link.dataset.tmClick = "identify";
    trackClick(link, config, track);
    expect(track).not.toHaveBeenCalled();
  });

  it("only sends explicit properties from the clicked control, as strings", () => {
    const wrapper = document.createElement("div");
    wrapper.dataset.tmPropPlan = "outer";
    wrapper.innerHTML = `
      <button data-tm-click="signup_click" data-tm-prop-plan="pro"
              data-tm-prop-price="49" data-tm-prop-label="A &amp; B" data-user="private">
        <span data-tm-prop-plan="inner">Sign up</span>
      </button>`;
    const track = vi.fn();
    trackClick(wrapper.querySelector("span"), config, track);
    expect(track).toHaveBeenCalledWith("signup_click", {
      plan: "pro",
      price: "49",
      label: "A & B",
    });
  });

  it("skips invalid and excess properties without losing the click", () => {
    const button = document.createElement("button");
    button.dataset.tmClick = "checkout";
    button.setAttribute("data-tm-prop-__proto__", "ignored");
    button.setAttribute("data-tm-prop-empty", "  ");
    button.setAttribute("data-tm-prop-long", "x".repeat(1025));
    button.setAttribute("data-tm-prop-invalid", "\0");
    const track = vi.fn();
    trackClick(button, config, track);
    expect(track).toHaveBeenCalledWith("checkout");
    for (let i = 0; i < 33; i++) {
      button.setAttribute(`data-tm-prop-key${i}`, "ok");
    }
    trackClick(button, config, track);
    expect(Object.keys(track.mock.calls[1][1])).toHaveLength(32);
    expect(track.mock.calls[1][1]).not.toHaveProperty("key32");
  });

  it("only sends the hostname of external HTTP(S) links when enabled", () => {
    const track = vi.fn();
    const link = document.createElement("a");
    link.innerHTML = "<span>Read more</span>";
    const options = {
      ...config,
      trackOutbound: true,
      allowedDomains: ["app.example.com"],
    };
    for (const href of [
      "/settings",
      "#anchor",
      "https://app.example.com/",
      "mailto:test@example.com",
      "tel:123",
      "ftp://external.test",
      "https://Docs.Example.org:8443/path?token=private#section",
    ]) {
      link.href = href;
      trackClick(link.firstElementChild, options, track);
    }
    expect(track.mock.calls).toEqual([
      ["outbound_click", { destination_domain: "docs.example.org" }],
    ]);
  });
});

describe("visibility", () => {
  it("skips visibility tracking when IntersectionObserver is unavailable", () => {
    expect(observeViews(vi.fn())).toBeUndefined();
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  function setup(html: string, initiallyHidden = false) {
    // Each tracker instance owns its document listeners and observers.
    vi.stubGlobal("document", document.implementation.createHTMLDocument());
    const hidden = vi
      .spyOn(document, "hidden", "get")
      .mockReturnValue(initiallyHidden);
    const observed = new Map<Element, Observer>();

    class Observer {
      thresholds: number[];
      constructor(
        readonly callback: (
          entries: Partial<IntersectionObserverEntry>[],
          observer: Observer,
        ) => void,
        options: { threshold: number },
      ) {
        this.thresholds = [options.threshold];
      }
      observe = (target: Element) => observed.set(target, this);
      unobserve = (target: Element) => observed.delete(target);
      disconnect = () => observed.clear();
      takeRecords = () => [];
    }
    vi.stubGlobal("IntersectionObserver", Observer);
    document.body.innerHTML = html;
    const track = vi.fn();
    const reset = observeViews(track)!;

    function intersect(target: Element, ratio: number, height = 10) {
      const observer = observed.get(target)!;
      observer.callback(
        [
          {
            target,
            intersectionRatio: ratio,
            intersectionRect: new DOMRect(0, 0, 10, height),
          },
        ],
        observer,
      );
    }

    return { track, observed, intersect, reset, hidden };
  }

  it("waits for the tab to be visible even for immediate views", () => {
    const { track, observed, intersect, hidden } = setup(
      '<section data-tm-view="pricing"></section>',
      true,
    );
    expect(observed.size).toBe(0);
    hidden.mockReturnValue(false);
    document.dispatchEvent(new Event("visibilitychange"));
    intersect(document.querySelector("section")!, 1);
    expect(track).toHaveBeenCalledWith("pricing");
  });

  it("counts each element once per page, including sections added after load", async () => {
    const { track, observed, intersect, reset } = setup(
      '<section data-tm-view="pricing_view"></section>',
    );
    const pricing = document.querySelector("section")!;
    expect(observed.has(pricing)).toBe(true);
    intersect(pricing, 0);
    intersect(pricing, 0.005);
    intersect(pricing, 1, 0);
    expect(track).not.toHaveBeenCalled();
    intersect(pricing, 0.01);
    expect(observed.has(pricing)).toBe(false);
    expect(track.mock.calls).toEqual([["pricing_view"]]);

    const wrapper = document.createElement("div");
    wrapper.innerHTML = '<section data-tm-view="faq_view"></section>';
    document.body.append(wrapper, pricing);
    await Promise.resolve();
    const faq = wrapper.firstElementChild!;
    expect(new Set(observed.keys())).toEqual(new Set([faq]));
    intersect(faq, 1);
    reset();
    expect(new Set(observed.keys())).toEqual(new Set([pricing, faq]));
    intersect(pricing, 1);
    expect(track.mock.calls).toEqual([
      ["pricing_view"],
      ["faq_view"],
      ["pricing_view"],
    ]);
  });

  it("respects independent thresholds and falls back to the original defaults for invalid options", () => {
    const { track, observed, intersect } = setup(`
      <section data-tm-view="first" data-tm-view-percent="75" data-tm-prop-plan="pro"></section>
      <section data-tm-view="second" data-tm-view-percent="100"></section>
      <section data-tm-view="third" data-tm-view-percent="101" data-tm-view-ms="1s"></section>
    `);
    const [first, second, third] = document.querySelectorAll("section");
    expect(observed.get(first)?.thresholds).toEqual([0.75]);
    intersect(first, 0.74);
    intersect(second, 0.99);
    expect(track).not.toHaveBeenCalled();
    intersect(third, 0.01);
    intersect(first, 0.75);
    intersect(second, 1);
    expect(track.mock.calls).toEqual([
      ["third"],
      ["first", { plan: "pro" }],
      ["second"],
    ]);
  });

  it("requires one continuous interval over the threshold and only counts once", () => {
    vi.useFakeTimers();
    const { track, intersect, observed } = setup(
      '<section data-tm-view="pricing" data-tm-view-percent="75" data-tm-view-ms="500"></section>',
    );
    const section = document.querySelector("section")!;
    intersect(section, 0.75);
    vi.advanceTimersByTime(400);
    intersect(section, 0.74);
    vi.advanceTimersByTime(100);
    intersect(section, 0.8);
    vi.advanceTimersByTime(250);
    intersect(section, 1);
    vi.advanceTimersByTime(249);
    expect(track).not.toHaveBeenCalled();
    vi.advanceTimersByTime(1);
    expect(track.mock.calls).toEqual([["pricing"]]);
    expect(observed.has(section)).toBe(false);
  });

  it("does not attribute a delayed view to a repurposed element", () => {
    vi.useFakeTimers();
    const { track, intersect } = setup(
      '<section data-tm-view="pricing" data-tm-view-ms="500"></section>',
    );
    const section = document.querySelector("section")!;
    intersect(section, 1);
    section.dataset.tmView = "reviews";
    vi.advanceTimersByTime(500);
    expect(track).not.toHaveBeenCalled();
  });

  it("cancels pending views when the tab hides, the route changes or the element is removed", async () => {
    vi.useFakeTimers();
    const { track, observed, intersect, reset, hidden } = setup(
      '<section data-tm-view="pricing" data-tm-view-ms="500"></section>',
    );
    const section = document.querySelector("section")!;
    intersect(section, 1);
    vi.advanceTimersByTime(300);
    hidden.mockReturnValue(true);
    document.dispatchEvent(new Event("visibilitychange"));
    expect(observed.size).toBe(0);
    vi.advanceTimersByTime(600);
    hidden.mockReturnValue(false);
    document.dispatchEvent(new Event("visibilitychange"));
    intersect(section, 1);
    vi.advanceTimersByTime(300);
    reset();
    vi.advanceTimersByTime(500);
    intersect(section, 1);
    section.remove();
    await Promise.resolve();
    expect(vi.getTimerCount()).toBe(0);
    expect(track).not.toHaveBeenCalled();
    document.body.append(section);
    await Promise.resolve();
    intersect(section, 1);
    vi.advanceTimersByTime(500);
    expect(track.mock.calls).toEqual([["pricing"]]);
  });
});
