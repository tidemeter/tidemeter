import { afterEach, expect, it, vi } from "vitest";
import { defaultUrlRules, sanitizeUrl } from "@tidemeter/tracker/privacy";
import { normalizeIp, trafficExclusions } from "@/lib/ingestion/ip";
import { getSessionSaltSecret, privacyRules } from "@/lib/ingestion/privacy";

const mocks = vi.hoisted(() => ({
  add: vi.fn(),
  link: vi.fn(),
  geo: vi.fn(async () => ({})),
}));
vi.mock("@/lib/ingestion/buffer", () => ({ eventBuffer: { add: mocks.add } }));
vi.mock("@/lib/analytics", () => ({
  getAnalyticsRepository: () => ({ linkVisitorIdentity: mocks.link }),
}));
vi.mock("@/lib/ingestion/geoip", () => ({ lookupGeo: mocks.geo }));

const event = {
  websiteId: "1",
  originHost: "example.com",
  ip: "192.0.2.1",
  userAgent: "Mozilla/5.0",
  url: "/users/123?ToKeN=fake&token=other&%61ccess-token=secret&utm_source=docs#fragment",
  referrer: "https://example.com/users/123?private=value",
  title: "Account 123",
  screen: "",
  language: "en",
  name: "test",
  data: { email: "private@example.com", plan: "pro" },
};

afterEach(() => {
  vi.clearAllMocks();
  vi.unstubAllEnvs();
  vi.resetModules();
});

it("requires a nonblank session salt in production", () => {
  vi.stubEnv("NODE_ENV", "production");
  for (const secret of [undefined, "", "   "]) {
    vi.stubEnv("SESSION_SALT_SECRET", secret);
    expect(getSessionSaltSecret).toThrow("SESSION_SALT_SECRET");
  }
  vi.stubEnv("SESSION_SALT_SECRET", " configured secret ");
  expect(getSessionSaltSecret()).toBe(" configured secret ");
});

it("sanitizes direct requests before buffering or extracting campaign fields", async () => {
  vi.stubEnv("EXCLUDED_QUERY_PARAMS", "utm_campaign");
  vi.stubEnv("URL_MASKS", "/teams/:team");
  vi.stubEnv("ALLOWED_EVENT_PROPERTIES", "plan");
  const { processEvent } = await import("@/lib/ingestion/processor");
  await processEvent(event);
  await processEvent({
    ...event,
    url: "https://other.example.com/teams/private/settings?utm_campaign=secret&sort=asc",
  });
  expect(mocks.add.mock.calls[0][0]).toMatchObject({
    urlPath: "/users/:id",
    urlQuery: "utm_source=docs",
    utmSource: "docs",
    referrerPath: "/users/:id",
    referrerDomain: "example.com",
    pageTitle: "",
    customData: { plan: "pro" },
  });
  expect(mocks.add.mock.calls[1][0]).toMatchObject({
    urlPath: "/teams/:team/settings",
    urlQuery: "sort=asc",
    hostname: "example.com",
    utmCampaign: "",
  });
  expect(JSON.stringify(mocks.add.mock.calls)).not.toMatch(
    /secret|private|fragment|fake|other|email/,
  );
});

it("keeps visits with malformed escapes and applies website masks", async () => {
  const { processEvent } = await import("@/lib/ingestion/processor");
  await processEvent({
    ...event,
    rules: privacyRules({ urlMasks: "/orders/:id" }),
    url: "/orders/123/50%off?token=fake&sort=asc",
    referrer: "/deals/80%?email=fake",
  });
  expect(mocks.add.mock.calls[0][0]).toMatchObject({
    urlPath: "/orders/:id/50%off",
    urlQuery: "sort=asc",
    referrerPath: "/deals/80%",
  });
});

it("filters nested names using built-in, server and website exclusions on direct requests", async () => {
  vi.stubEnv("EXCLUDED_QUERY_PARAMS", "invite");
  const { processEvent } = await import("@/lib/ingestion/processor");
  await processEvent({
    ...event,
    rules: privacyRules({
      excludedQueryParams: "customer_id,filter[internal]",
    }),
    url: "/?contact%5BEmail%5D=a&account[access_token][0]=b&meta.invite=c&order[customer-id]=d&filter[internal]=e&internal=ok&utm_source=docs",
  });
  expect(mocks.add.mock.calls[0][0]).toMatchObject({
    urlQuery: "internal=ok&utm_source=docs",
    utmSource: "docs",
    pageTitle: "",
  });
});

it.each(["me", "foo"])(
  "applies the same nested masks before and after the tracker hides %s",
  async (account) => {
    vi.stubEnv("URL_MASKS", "/accounts/me/invoices/:invoice");
    const rules = privacyRules({ urlMasks: "/users/me/orders/:order" });
    const { processEvent } = await import("@/lib/ingestion/processor");
    const url = `/users/${account}/orders/12345/edit`;
    const referrer = `https://example.com/accounts/${account}/invoices/987`;
    await processEvent({ ...event, url, referrer, rules });
    await processEvent({
      ...event,
      url: sanitizeUrl(url),
      referrer: sanitizeUrl(referrer, defaultUrlRules, true),
      rules,
    });
    expect(mocks.add).toHaveBeenCalledTimes(2);
    for (const [stored] of mocks.add.mock.calls) {
      expect(stored).toMatchObject({
        urlPath: "/users/:id/orders/:order/edit",
        referrerPath: "/accounts/:id/invoices/:invoice",
      });
    }
  },
);

it("checks column limits after masking and encoding, before batching", async () => {
  const { processEvent } = await import("@/lib/ingestion/processor");
  const rules = privacyRules({ urlMasks: "/orders/:id" });
  const path = "/orders/x/".padEnd(2048, "a");
  await processEvent({ ...event, url: path, rules });
  expect(mocks.add).not.toHaveBeenCalled();

  await processEvent({
    ...event,
    url:
      "/?token=drop&utm_source=docs&utm_term=" +
      "a".repeat(256) +
      "&q=" +
      "~".repeat(700),
    referrer: path,
    screen: "x".repeat(17),
    rules,
  });
  expect(mocks.add).toHaveBeenCalledOnce();
  expect(mocks.add.mock.calls[0][0]).toMatchObject({
    urlPath: "/",
    urlQuery: "",
    referrerPath: "",
    screenSize: "",
    utmSource: "docs",
    utmTerm: "",
  });
});

it("drops malformed URLs and can exclude every parameter and property", async () => {
  vi.stubEnv("EXCLUDED_QUERY_PARAMS", "*");
  vi.stubEnv("ALLOWED_EVENT_PROPERTIES", "");
  const { processEvent } = await import("@/lib/ingestion/processor");
  await processEvent({ ...event, url: "broken?token=fake" });
  await processEvent(event);
  expect(mocks.add).toHaveBeenCalledTimes(1);
  expect(mocks.add.mock.calls[0][0]).toMatchObject({
    urlQuery: "",
    utmSource: "",
    customData: undefined,
  });
});

it("excludes private and configured networks before GeoIP, identity linking or storage", async () => {
  vi.stubEnv("EXCLUDE_PRIVATE_IPS", "true");
  vi.stubEnv("EXCLUDED_IPS", "203.0.113.0/24, 2001:db8:1::/48, 192.0.2.10");
  const { processEvent } = await import("@/lib/ingestion/processor");
  for (const ip of [
    "10.1.2.3",
    "::1",
    "fd00::1",
    "::ffff:192.168.1.1",
    "172.16.0.1:42",
    "203.0.113.255",
    "[2001:db8:1::7]:443",
    "192.0.2.10",
    "invalid",
  ]) {
    await processEvent({ ...event, ip, userId: "abc" });
    await processEvent({ ...event, ip, userId: "abc", name: "identify" });
  }
  expect(mocks.geo).not.toHaveBeenCalled();
  expect(mocks.link).not.toHaveBeenCalled();
  expect(mocks.add).not.toHaveBeenCalled();
  await processEvent({ ...event, userId: "abc" });
  expect(mocks.link).toHaveBeenCalledTimes(1);
  expect(mocks.add).toHaveBeenCalledTimes(1);
});

it("allows local testing without bypassing explicit exclusions", () => {
  vi.stubEnv("EXCLUDE_PRIVATE_IPS", "false");
  vi.stubEnv("EXCLUDED_IPS", "10.0.0.0/8");
  const excluded = trafficExclusions();
  expect(excluded(normalizeIp("127.0.0.1:8000"))).toBe(false);
  expect(excluded("10.0.0.1")).toBe(true);
});

it("validates server rules at runtime without failing module imports", async () => {
  vi.stubEnv("EXCLUDED_IPS", "10.0.0.0/33");
  const { processEvent } = await import("@/lib/ingestion/processor");
  expect(trafficExclusions).toThrow("EXCLUDED_IPS");
  await expect(processEvent(event)).rejects.toThrow("EXCLUDED_IPS");
  expect(mocks.add).not.toHaveBeenCalled();
  vi.stubEnv("URL_MASKS", "bad");
  expect(privacyRules).toThrow("URL_MASKS");
});

it("extends exclusions and masks while allowing an explicit empty property list", () => {
  vi.stubEnv("EXCLUDED_QUERY_PARAMS", "invite");
  vi.stubEnv("URL_MASKS", "/teams/:id");
  vi.stubEnv("ALLOWED_EVENT_PROPERTIES", "plan");
  const rules = privacyRules({
    excludedQueryParams: "preview",
    urlMasks: "/projects/:id",
    allowedEventProperties: "",
  });
  expect(rules.excludedParams).toEqual(
    expect.arrayContaining(["email", "invite", "preview"]),
  );
  expect(rules.masks).toContain("/teams/:id");
  expect(rules.masks).toContain("/projects/:id");
  expect(rules.properties).toEqual([]);
  expect(privacyRules({ allowedEventProperties: null }).properties).toEqual([
    "plan",
  ]);
});
