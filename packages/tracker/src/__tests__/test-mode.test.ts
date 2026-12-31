import { afterEach, expect, it, vi } from "vitest";

const endpoint = "https://analytics.example.com/api/collect";
const testId = "0123456789_-0123456789_-01234567";
const link = `/users/123?tm_test=1&search=private#tm-test=${testId}`;
const request = vi.fn<typeof fetch>();
const { pushState, replaceState } = history;
const page = window as Window & {
  tidemeter?: {
    track(name: string, data?: Record<string, string>): void;
    identify(id: string): void;
  };
};

async function load(url: string, attributes: Record<string, string> = {}) {
  vi.resetModules();
  replaceState.call(history, null, "", url);
  const script = document.createElement("script");
  script.src = "https://analytics.example.com/t.js";
  script.dataset.websiteId = "site";
  Object.assign(script.dataset, attributes);
  vi.spyOn(document, "currentScript", "get").mockReturnValue(script);
  vi.stubGlobal("fetch", request.mockResolvedValue(new Response()));
  await import("../index");
}

// jsdom's Blob supports FileReader but doesn't implement Blob.text().
async function payload(init?: RequestInit) {
  const body = init?.body;
  if (!(body instanceof Blob)) throw new Error("Missing JSON body");
  const text = await new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result));
    reader.onerror = () => reject(reader.error);
    reader.readAsText(body);
  });
  return JSON.parse(text);
}

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  request.mockReset();
  delete page.tidemeter;
  history.pushState = pushState;
  history.replaceState = replaceState;
  history.replaceState(null, "", "/");
  sessionStorage.clear();
});

it("keeps live pageviews on the normal endpoint without writing storage", async () => {
  await load("/welcome");
  expect(sessionStorage.length).toBe(0);
  expect(request.mock.calls[0][0]).toBe(endpoint);
  expect(await payload(request.mock.calls[0][1])).toMatchObject({
    tracker: true,
    name: "pageview",
  });
});

it("omits cookies and referrers even when the browser supports beacons", async () => {
  const sendBeacon = vi.fn();
  vi.stubGlobal("navigator", { sendBeacon });
  await load(link);
  expect(sendBeacon).not.toHaveBeenCalled();
  expect(request.mock.calls[0][1]).toMatchObject({
    credentials: "omit",
    referrerPolicy: "no-referrer",
    keepalive: true,
  });
});

it("sends only masked paths and property names throughout a private tab", async () => {
  await load(link);
  page.tidemeter!.identify("secret-user");
  page.tidemeter!.track("identify");
  page.tidemeter!.track("signup", { plan: "private" });
  history.pushState(null, "", "/next?q=private");
  await load("/reloaded");

  const base = { websiteId: "site", testId, url: "/users/:id" };
  const view = { ...base, name: "pageview", keys: [] };
  const events = request.mock.calls.map(([url, init]) => {
    expect(url).toBe(`${endpoint}/test`);
    return payload(init);
  });
  expect(await Promise.all(events)).toEqual([
    view,
    { ...base, name: "signup", keys: ["plan"] },
    { ...view, url: "/next" },
    { ...view, url: "/reloaded" },
  ]);
});

it("signals a manual installation without inventing a pageview", async () => {
  await load(link, { autoTrack: "false" });
  expect(request.mock.calls[0][0]).toBe(`${endpoint}/test`);
  expect(await payload(request.mock.calls[0][1])).toEqual({
    websiteId: "site",
    testId,
    url: "/users/:id",
    name: "",
    keys: [],
  });
});

it.each(["/?tm_test=1", "/#tm-test=bad"])(
  "never sends live traffic for a broken test link %s",
  async (url) => {
    await load(url);
    await load("/next");
    expect(request).not.toHaveBeenCalled();
  },
);

it("honors domain exclusions before starting a test", async () => {
  await load(link, { domains: "other.example" });
  expect(request).not.toHaveBeenCalled();
  expect(sessionStorage.length).toBe(0);
});

it("keeps the marked page private when storage is disabled", async () => {
  vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => {
    throw new DOMException("Storage blocked", "SecurityError");
  });
  await load(link);
  expect(request.mock.calls[0][0]).toBe(`${endpoint}/test`);
});

it("stops sending after expiry and keeps subsequent pages isolated", async () => {
  request.mockResolvedValueOnce(new Response(null, { status: 404 }));
  await load(link);
  page.tidemeter!.track("signup");
  await load("/next");
  expect(request).toHaveBeenCalledOnce();
  expect(request.mock.calls[0][0]).toBe(`${endpoint}/test`);
});

it("never falls back to live collection when the test endpoint fails", async () => {
  request.mockRejectedValueOnce(new Error("network unavailable"));
  await load(link);
  await Promise.resolve();
  expect(request).toHaveBeenCalledOnce();
  expect(request.mock.calls[0][0]).toBe(`${endpoint}/test`);
});
