import { randomInt, randomUUID } from "node:crypto";
import { describe, expect, it } from "vitest";
import { summarizeSessions } from "../adapters/postgres";
import { createAnalyticsRepository } from "../factory";
import { buildFunnelResult } from "../funnel";
import type { FunnelStepDefinition, PageEvent, StatsFilter } from "../types";

const start = Date.parse("2026-01-01T10:00:00Z");
const dateRange = { from: new Date(start), to: new Date(start + 60_000) };

function event(
  seconds: number,
  urlPath: string,
  fields: Partial<PageEvent> = {},
): PageEvent {
  return {
    websiteId: "1",
    visitorId: "visitor",
    sessionId: "visit",
    timestamp: new Date(start + seconds * 1000),
    eventName: "pageview",
    urlPath,
    urlQuery: "",
    referrerPath: "",
    referrerDomain: "",
    utmSource: "",
    utmMedium: "",
    utmCampaign: "",
    utmContent: "",
    utmTerm: "",
    country: "",
    region: "",
    city: "",
    browser: "",
    browserVersion: "",
    os: "",
    osVersion: "",
    deviceType: "desktop",
    screenSize: "",
    pageTitle: "",
    hostname: "example.com",
    ...fields,
  };
}

describe("session summaries", () => {
  it("counts a single event as a bounce, including a custom event", () => {
    const [visit] = summarizeSessions([
      event(0, "/home", { eventName: "signup" }),
    ]);
    expect(visit).toMatchObject({
      entryPage: "/home",
      exitPage: "/home",
      pageviews: 0,
      events: 1,
      duration: 0,
      isBounce: true,
    });
  });

  it("groups interleaved visits and uses the earliest event for attribution", () => {
    const visits = summarizeSessions([
      event(8.9, "/end"),
      event(3, "/other", { sessionId: "other", visitorId: "other" }),
      event(1, "/home", {
        utmSource: "email",
        country: "GB",
        browser: "Safari",
      }),
      event(4, "/home", { eventName: "click" }),
    ]);
    expect(visits).toHaveLength(2);
    expect(visits[0]).toMatchObject({
      entryPage: "/home",
      exitPage: "/end",
      duration: 7,
      pageviews: 2,
      events: 1,
      isBounce: false,
      utmSource: "email",
      country: "GB",
      browser: "Safari",
    });
    expect(visits[1]).toMatchObject({ pageviews: 1, isBounce: true });
  });
});

const funnelSteps: FunnelStepDefinition[] = [
  {
    name: "Pricing",
    matchType: "url_path",
    matchOperator: "equals",
    matchValue: "/pricing",
  },
  {
    name: "Registration",
    matchType: "url_path",
    matchOperator: "starts_with",
    matchValue: "/register",
  },
  {
    name: "Completed signup",
    matchType: "event_name",
    matchOperator: "equals",
    matchValue: "signup",
  },
];

it("uses entrants for conversion and the previous step for drop-off", () => {
  const result = buildFunnelResult(funnelSteps, [4, 3, 1]);
  expect(result.steps.map((step) => step.conversionRate)).toEqual([
    100, 75, 25,
  ]);
  expect(result.steps.map((step) => step.dropoffRate)).toEqual([
    0,
    25,
    (2 / 3) * 100,
  ]);
  expect(result.overallConversionRate).toBe(25);
});

it("returns zero rates when nobody enters the funnel", () => {
  const result = buildFunnelResult(funnelSteps, [0, 0, 0]);
  expect(result.overallConversionRate).toBe(0);
  for (const step of result.steps) {
    expect(step.conversionRate).toBe(0);
    expect(step.dropoffRate).toBe(0);
  }
});

// Opt in with an isolated analytics database initialized with the regular schema.
const databases = [
  { type: "postgresql", url: process.env.TEST_POSTGRES_URL },
  { type: "clickhouse", url: process.env.TEST_CLICKHOUSE_URL },
] as const;

for (const { type, url } of databases) {
  it.skipIf(!url)(
    `${type} reports a site's latest tracking signals and recent counts`,
    async () => {
      const repo = await createAnalyticsRepository(
        type === "postgresql" ? { type, url } : { type, clickhouseUrl: url },
      );
      const visit = { websiteId: randomUUID(), sessionId: randomUUID() };
      const other = { websiteId: randomUUID(), sessionId: randomUUID() };
      const signup = { ...visit, eventName: "signup" };
      const since = new Date(start + 500);
      const empty = {
        lastPageviewAt: null,
        lastTrackerAt: null,
        lastHostname: null,
        customEvents: 0,
        excludedProperties: 0,
      };
      try {
        expect(await repo.getTrackingStatus(visit.websiteId, since)).toEqual(empty);

        // A legacy event can lack both the hostname and the script marker.
        await repo.insertEvents([
          event(0.6, "/", { ...signup, hostname: "" }),
          event(1, "/", { ...other, tracker: true, excludedProperties: 32 }),
          event(2, "/", { ...other, eventName: "signup" }),
        ]);
        expect(await repo.getTrackingStatus(visit.websiteId, since)).toEqual({
          ...empty,
          customEvents: 1,
        });

        // Count only recent events, but keep the latest known signals even
        // if they predate the cutoff or arrive in a later batch.
        await repo.insertEvents([
          event(0.321, "/", { ...visit, tracker: true, excludedProperties: 1 }),
          event(0.32, "/", visit),
          event(0.499, "/", { ...signup, tracker: true, excludedProperties: 2 }),
          event(0.5, "/", {
            ...signup,
            hostname: "app.example.com",
            excludedProperties: 3,
          }),
          event(0.7, "/", { ...visit, eventName: "identify" }),
        ]);
        const latest = {
          lastPageviewAt: new Date(start + 321),
          lastTrackerAt: new Date(start + 499),
          lastHostname: "app.example.com",
        };
        expect(await repo.getTrackingStatus(visit.websiteId, since)).toEqual({
          ...latest,
          customEvents: 2,
          excludedProperties: 3,
        });
        expect(
          await repo.getTrackingStatus(visit.websiteId, dateRange.from),
        ).toEqual({
          ...latest,
          customEvents: 3,
          excludedProperties: 6,
        });
      } finally {
        await repo.close();
      }
    },
  );

  it.skipIf(!url)(
    `${type} aligns chart dates with UTC days, Mondays and month starts`,
    async () => {
      const repo = await createAnalyticsRepository(
        type === "postgresql" ? { type, url } : { type, clickhouseUrl: url },
      );
      const websiteId = randomUUID();
      const timestamp = new Date("2026-03-01T00:15:00Z");
      try {
        await repo.insertEvents([
          event(0, "/", { websiteId, timestamp, sessionId: randomUUID() }),
        ]);
        const query = {
          websiteId,
          dateRange: { from: timestamp, to: timestamp },
        };
        for (const interval of ["hour", "day", "week", "month"] as const) {
          const { data } = await repo.getTimeSeries(query, interval);
          expect(data[0].date.slice(0, 10)).toBe(
            interval === "week" ? "2026-02-23" : "2026-03-01",
          );
        }
      } finally {
        await repo.close();
      }
    },
  );

  it.skipIf(!url)(
    `${type} counts exact goal matches within the site's alert window`,
    async () => {
      const repo = await createAnalyticsRepository(
        type === "postgresql" ? { type, url } : { type, clickhouseUrl: url },
      );
      const websiteId = randomUUID();
      const visit = { websiteId, sessionId: randomUUID() };
      const lead = { ...visit, eventName: "lead's_form" };
      try {
        await repo.insertEvents([
          event(0, "/", visit),
          event(0.124, "/thanks", lead),
          event(0.125, "/thanks", lead),
          event(0.25, "/thanks", lead),
          event(0.375, "/thanks/extra", { websiteId, sessionId: randomUUID() }),
          event(0.5, "/thanks", { websiteId, sessionId: randomUUID() }),
          event(0.501, "/thanks", visit),
          event(0.25, "/thanks", {
            websiteId: randomUUID(),
            sessionId: randomUUID(),
          }),
        ]);
        const counts = await repo.countGoalCompletions(
          websiteId,
          { from: new Date(start + 125), to: new Date(start + 500) },
          [
            { type: "event", value: lead.eventName },
            { type: "event", value: "missing" },
            { type: "page", value: "/thanks" },
          ],
        );
        expect(counts).toEqual([2, 0, 1]);
      } finally {
        await repo.close();
      }
    },
  );

  it.skipIf(!url)(
    `${type} attributes traffic, goals and event properties to the entry channel`,
    async () => {
      const repo = await createAnalyticsRepository(
        type === "postgresql" ? { type, url } : { type, clickhouseUrl: url },
      );
      const websiteId = randomUUID();
      const query = {
        websiteId,
        domain: "Example.com",
        dateRange,
        goal: { type: "event" as const, value: "signup" },
      };
      const entries = [
        {
          utmSource: "instagram",
          utmMedium: "Paid_Social",
          utmContent: "video",
          utmTerm: "shoes",
        },
        { utmMedium: "EMAIL", referrerDomain: "google.com" },
        { utmSource: "twitter", referrerDomain: "bing.com" },
        { referrerDomain: "www.google.co.uk" },
        { referrerDomain: "gemini.google.com" },
        { referrerDomain: "notchatgpt.com" },
        { referrerDomain: "app.example.com" },
      ];
      try {
        await repo.insertEvents(
          entries.flatMap((entry, i) => {
            const visit = {
              websiteId,
              sessionId: randomUUID(),
              visitorId: String(i),
            };
            return [
              event(0, "/", { ...visit, ...entry }),
              event(1, "/pricing", { ...visit, utmMedium: "social" }),
              event(2, "/signup", {
                ...visit,
                eventName: "signup",
                customData: { plan: String(i) },
              }),
            ];
          }),
        );
        const channels = [
          "AI referrals",
          "Direct / unknown",
          "Email",
          "Paid",
          "Referral",
          "Search",
          "Social",
        ];
        const traffic = await repo.getBreakdown(query, "channel");
        expect(traffic.data.map((row) => row.value).sort()).toEqual(channels);
        for (const row of traffic.data) {
          expect(row).toMatchObject({ visitors: 1, pageviews: 2 });
        }
        const report = await repo.getGoalReport(query);
        expect(report.channels.map((row) => row.value)).toEqual(channels);
        const paid = {
          ...query,
          dateRange: { from: new Date(start + 500), to: dateRange.to },
          filters: [
            { property: "channel", operator: "eq" as const, value: "Paid" },
          ],
        };
        expect(await repo.getStats(paid)).toMatchObject({
          sessions: 1,
          pageviews: 1,
        });
        expect((await repo.getTimeSeries(paid, "hour")).data).toMatchObject([
          { pageviews: 1 },
        ]);
        expect((await repo.getGoalReport(paid)).channels).toMatchObject([
          { value: "Paid", sessions: 1, completions: 1 },
        ]);
        expect(await repo.getGoalProperties(paid, ["plan"])).toEqual([
          { name: "plan", total: 1, values: [{ value: "0", completions: 1 }] },
        ]);
        for (const [property, value] of [
          ["utm_content", "video"],
          ["utm_term", "shoes"],
        ] as const) {
          const result = await repo.getBreakdown(query, property);
          expect(result.data).toMatchObject([{ value, visitors: 1 }]);
        }
      } finally {
        await repo.close();
      }
    },
  );

  it.skipIf(!url)(
    `${type} retains entry attribution and full duration across half-hour boundaries`,
    async () => {
      const repo = await createAnalyticsRepository(
        type === "postgresql" ? { type, url } : { type, clickhouseUrl: url },
      );
      const websiteId = randomUUID();
      const visit = { websiteId, sessionId: randomUUID() };
      const app = { ...visit, hostname: "app.example.com" };
      const signup = { ...app, eventName: "signup" };
      const query = {
        websiteId,
        domain: "example.com",
        goal: { type: "event" as const, value: "signup" },
        dateRange: {
          from: new Date("2026-01-01T10:29:00Z"),
          to: new Date("2026-01-01T10:31:00Z"),
        },
      };
      try {
        // A second collector can flush the signup before the landing page.
        await repo.insertEvents([
          event(31 * 60, "/register", signup),
          event(52 * 60, "/pricing", visit),
          event(65 * 60, "/", { ...visit, hostname: "docs.example.com" }),
          event(70 * 60, "/", app),
          event(71 * 60, "/upgrade", signup),
          event(95 * 60, "/done", app),
        ]);
        await repo.insertEvent(
          event(29 * 60, "/landing", { ...visit, utmCampaign: "launch" }),
        );
        expect((await repo.getGoalReport(query)).campaigns).toMatchObject([
          { value: "launch", sessions: 1, completions: 1 },
        ]);

        const hosts = await repo.getBreakdown(
          {
            websiteId,
            dateRange: {
              from: query.dateRange.from,
              to: new Date("2026-01-01T11:35:00Z"),
            },
          },
          "hostname",
        );
        const views = hosts.data.map((row) => [row.value, row.pageviews]);
        expect(Object.fromEntries(views)).toEqual({
          "example.com": 2,
          "app.example.com": 2,
          "docs.example.com": 1,
        });

        // The entry is over 30 minutes before this range and the exit is
        // after it. Only the matching app pageview and signup count here.
        const partial = {
          ...query,
          dateRange: {
            from: new Date("2026-01-01T11:05:00Z"),
            to: new Date("2026-01-01T11:11:00Z"),
          },
          filters: [
            { property: "entry_page", operator: "eq", value: "/landing" },
            { property: "exit_page", operator: "eq", value: "/done" },
            { property: "hostname", operator: "eq", value: app.hostname },
          ] satisfies StatsFilter[],
        };
        expect(await repo.getStats(partial)).toMatchObject({
          sessions: 1,
          pageviews: 1,
          viewsPerVisit: 5,
          avgDuration: 66 * 60,
        });
        expect((await repo.getGoalReport(partial)).campaigns).toMatchObject([
          { value: "launch", sessions: 1, completions: 1 },
        ]);
        const visitors = await repo.getVisitors(
          websiteId,
          partial.dateRange,
          1,
          10,
        );
        expect(visitors.total).toBe(1);
        const journeys = await repo.getVisitorSessions(
          websiteId,
          "visitor",
          partial.dateRange,
        );
        expect(journeys).toMatchObject([
          { entryPage: "/landing", exitPage: "/done", duration: 66 * 60 },
        ]);
      } finally {
        await repo.close();
      }
    },
  );

  it.skipIf(!url)(
    `${type} attributes goals to entry sessions and filters qualifying pageviews only`,
    async () => {
      const repo = await createAnalyticsRepository(
        type === "postgresql" ? { type, url } : { type, clickhouseUrl: url },
      );
      const websiteId = randomUUID();
      const first = { websiteId, sessionId: randomUUID() };
      const next = { websiteId, sessionId: randomUUID() };
      const query = {
        websiteId,
        dateRange: { from: dateRange.from, to: new Date(start + 1_800_000) },
        domain: "Example.com",
        goal: { type: "event" as const, value: "signup" },
      };
      try {
        await repo.insertEvents([
          event(0, "/", {
            ...first,
            utmSource: "twitter",
            utmCampaign: "launch",
            referrerDomain: "t.co",
          }),
          event(1, "/pricing", first),
          event(2, "/signup", { ...first, eventName: "signup" }),
          event(2.5, "/signup", { ...first, eventName: "signup" }),
          event(3, "/success", first),
          // A second visit by the same visitor never inherits conversion credit.
          event(1800, "/pricing", {
            ...next,
            referrerDomain: "app.example.com",
          }),
          event(1800.1, "/success", { ...next, eventName: "signup" }),
          event(1, "/about", {
            websiteId,
            sessionId: randomUUID(),
            referrerDomain: "otherexample.com",
          }),
          // Exclude goal-only sessions, and never cross site boundaries.
          event(3, "/success", {
            websiteId,
            sessionId: randomUUID(),
            eventName: "signup",
          }),
          event(1, "/other", {
            websiteId: randomUUID(),
            sessionId: randomUUID(),
          }),
        ]);
        expect(await repo.getGoalOptions(query)).toEqual({
          events: ["signup"],
          pages: ["/pricing", "/", "/about", "/success"],
        });
        const report = await repo.getGoalReport(query);
        expect(report.summary).toEqual({
          sessions: 3,
          convertedSessions: 1,
          completions: 2,
          conversionRate: (1 / 3) * 100,
        });
        expect(report.sources).toMatchObject([
          { value: "Direct / unknown", convertedSessions: 0 },
          { value: "otherexample.com", convertedSessions: 0 },
          { value: "twitter", convertedSessions: 1 },
        ]);
        expect(report.campaigns).toMatchObject([
          { value: "No campaign", sessions: 2, completions: 0 },
          { value: "launch", sessions: 1, completions: 2 },
        ]);
        // The signup at 1800.1s falls just after the report. Its pageview at
        // 1800s must not also qualify the session for the following period.
        const following = {
          ...query,
          dateRange: {
            from: new Date(start + 1_800_001),
            to: new Date(start + 1_801_000),
          },
        };
        expect((await repo.getStats(following)).sessions).toBe(0);
        expect((await repo.getGoalReport(following)).summary.sessions).toBe(0);

        const filtered = await repo.getGoalReport({
          ...query,
          filters: [
            { property: "utm_campaign", operator: "eq", value: "launch" },
            { property: "exit_page", operator: "eq", value: "/success" },
          ],
        });
        expect(filtered.summary).toEqual({
          sessions: 1,
          convertedSessions: 1,
          completions: 2,
          conversionRate: 100,
        });
        const partial = await repo.getGoalReport({
          ...query,
          dateRange: { from: new Date(start + 2_100), to: dateRange.to },
          filters: [{ property: "entry_page", operator: "eq", value: "/" }],
        });
        expect(partial.entryPages).toMatchObject([
          { value: "/", completions: 1 },
        ]);
        expect(partial.campaigns).toMatchObject([
          { value: "launch", completions: 1 },
        ]);
        const page = await repo.getGoalReport({
          ...query,
          goal: { type: "page", value: "/signup" },
        });
        expect(page.summary).toMatchObject({
          sessions: 3,
          completions: 0,
          conversionRate: 0,
        });
        const success = await repo.getGoalReport({
          ...query,
          goal: { type: "page", value: "/success" },
          filters: [
            { property: "url_path", operator: "eq", value: "/pricing" },
          ],
        });
        expect(success.summary).toMatchObject({
          sessions: 2,
          completions: 1,
          conversionRate: 50,
        });
        const excluded = await repo.getGoalReport({
          ...query,
          filters: [
            { property: "entry_page", operator: "eq", value: "/" },
            { property: "exit_page", operator: "eq", value: "/pricing" },
          ],
        });
        expect(excluded.summary).toMatchObject({
          sessions: 0,
          conversionRate: null,
        });
        expect(excluded.sources).toEqual([]);
      } finally {
        await repo.close();
      }
    },
  );

  it.skipIf(!url)(
    `${type} attributes later goals to the visit's first matching pageview`,
    async () => {
      const repo = await createAnalyticsRepository(
        type === "postgresql" ? { type, url } : { type, clickhouseUrl: url },
      );
      const websiteId = randomUUID();
      const first = { websiteId, sessionId: randomUUID() };
      const next = { websiteId, sessionId: randomUUID() };
      const signup = { ...first, eventName: "signup" };
      const query = {
        websiteId,
        domain: "example.com",
        dateRange: { from: new Date(start + 125), to: dateRange.to },
        goal: { type: "event" as const, value: "signup" },
        filters: [
          { property: "url_path", operator: "eq" as const, value: "/pricing" },
        ],
        trend: { intervalMs: 1000, count: 60 },
      };
      try {
        await repo.insertEvents([
          event(0, "/landing", { ...first, utmSource: "newsletter" }),
          event(0.5, "/about", first),
          // Opposite sides of the bucket boundary, one millisecond apart.
          event(2.124, "/pricing", first),
          event(2.125, "/pricing", next),
          event(2.2, "/signup", signup),
          event(2.3, "/pricing", first),
          event(4, "/signup", signup),
          event(5, "/success", first),
        ]);
        const report = await repo.getGoalReport(query);
        expect(report.trend).toMatchObject([
          { index: 1, sessions: 1, convertedSessions: 1, completions: 2 },
          { index: 2, sessions: 1, convertedSessions: 0, completions: 0 },
        ]);
        expect(report.contributions).toEqual([
          { source: "newsletter", completions: 2 },
        ]);

        const selected = {
          ...query,
          firstViewRange: {
            from: new Date(start + 1_125),
            to: new Date(start + 2_124),
          },
        };
        const sessions = await repo.getGoalSessions(selected, "newsletter");
        expect(sessions).toEqual([
          {
            visitorId: "visitor",
            sessionId: first.sessionId,
            firstView: "2026-01-01T10:00:02.124Z",
            source: "newsletter",
            entryPage: "/landing",
            completions: 2,
          },
        ]);
        expect(await repo.getGoalSessions(selected, "news%")).toEqual([]);
        expect(
          await repo.getGoalSessions({
            ...selected,
            goal: { type: "page", value: "/success" },
          }),
        ).toEqual([{ ...sessions[0], completions: 1 }]);

        const [{ visitorId, sessionId }] = sessions;
        const journey = await repo.getVisitorSessions(
          websiteId,
          visitorId,
          query.dateRange,
          1,
          { sessionId },
        );
        expect(journey).toMatchObject([{ sessionId, entryPage: "/landing" }]);

        const later = {
          ...query,
          firstViewRange: {
            from: new Date(start + 2_125),
            to: new Date(start + 3_124),
          },
        };
        expect((await repo.getGoalReport(later)).summary).toMatchObject({
          sessions: 1,
          completions: 0,
        });
        expect(await repo.getGoalSessions(later)).toEqual([]);
      } finally {
        await repo.close();
      }
    },
  );

  it.skipIf(!url)(
    `${type} keeps every goal bucket and source contribution beyond the top ten`,
    async () => {
      const repo = await createAnalyticsRepository(
        type === "postgresql" ? { type, url } : { type, clickhouseUrl: url },
      );
      const websiteId = randomUUID();
      const sources = Array.from({ length: 21 }, (_, i) => `source-${i + 10}`);
      const query = {
        websiteId,
        domain: "example.com",
        dateRange,
        goal: { type: "page" as const, value: "/success" },
        trend: { intervalMs: 1000, count: 60 },
      };
      try {
        await repo.insertEvents(
          sources.map((utmSource, i) =>
            event(i, "/success", {
              websiteId,
              sessionId: randomUUID(),
              utmSource,
            }),
          ),
        );
        const report = await repo.getGoalReport(query);
        expect(report.sources.at(-1)).toMatchObject({
          other: true,
          completions: 11,
        });
        expect(report.trend?.map((row) => row.index)).toEqual(
          sources.map((_, i) => i),
        );
        expect(report.contributions).toEqual(
          sources.map((source) => ({ source, completions: 1 })),
        );
        // A rolling range ending at exactly 20 seconds has 20 intervals.
        // The last one includes visits at both 19 and 20 seconds.
        const rolling = await repo.getGoalReport({
          ...query,
          dateRange: { from: dateRange.from, to: new Date(start + 20_000) },
          trend: { intervalMs: 1000, count: 20 },
        });
        expect(rolling.trend).toHaveLength(20);
        expect(rolling.trend?.at(-1)).toMatchObject({
          index: 19,
          completions: 2,
        });
        const sessions = await repo.getGoalSessions(query);
        expect(sessions.map((row) => row.source)).toEqual(
          sources.slice(1).reverse(),
        );
      } finally {
        await repo.close();
      }
    },
  );

  it.skipIf(!url)(
    `${type} counts only allowed properties on goal events in eligible visits`,
    async () => {
      const repo = await createAnalyticsRepository(
        type === "postgresql" ? { type, url } : { type, clickhouseUrl: url },
      );
      const site = { websiteId: randomUUID(), sessionId: randomUUID() };
      const query = {
        websiteId: site.websiteId,
        domain: "example.com",
        dateRange,
        goal: { type: "event" as const, value: "signup" },
        filters: [
          { property: "url_path", operator: "eq" as const, value: "/" },
        ],
      };
      const signup = { ...site, eventName: "signup" };
      const free = { ...signup, customData: { plan: "free" } };
      const otherVisit = { ...site, sessionId: randomUUID() };
      const codes = Array.from({ length: 11 }, (_, i) => String(i));
      try {
        await repo.insertEvents([
          event(0, "/", site),
          event(1, "/", site),
          event(2, "/done", {
            ...signup,
            customData: {
              plan: "pro",
              price: 12.5,
              trial: false,
              seats: 0,
              private: "hidden",
            },
          }),
          event(3, "/done", { ...signup, customData: { plan: "pro" } }),
          event(4, "/done", free),
          event(5, "/done", signup),
          event(6, "/done", { ...free, eventName: "upgrade" }),
          event(6.5, "/other", otherVisit),
          event(7, "/done", { ...free, ...otherVisit }),
          event(8, "/done", { ...free, visitorId: "another" }),
          event(9, "/done", { ...free, websiteId: randomUUID() }),
          event(9.5, "/done", {
            ...signup,
            // @ts-expect-error Old data may contain non-scalar values.
            customData: { plan: { private: "hidden" }, trial: null },
          }),
          event(60.001, "/done", free),
          ...codes.map((code, i) =>
            event(10 + i, "/done", { ...signup, customData: { code } }),
          ),
        ]);
        const allowed = ["plan", "price", "trial", "seats"];
        expect(await repo.getGoalProperties(query, allowed)).toEqual([
          {
            name: "plan",
            total: 3,
            values: [
              { value: "pro", completions: 2 },
              { value: "free", completions: 1 },
            ],
          },
          {
            name: "price",
            total: 1,
            values: [{ value: "12.5", completions: 1 }],
          },
          { name: "seats", total: 1, values: [{ value: "0", completions: 1 }] },
          {
            name: "trial",
            total: 1,
            values: [{ value: "false", completions: 1 }],
          },
        ]);
        const [code] = await repo.getGoalProperties(query, ["code"]);
        expect(code.total).toBe(11);
        expect(code.values.map((row) => row.value)).toEqual(
          [...codes].sort().slice(0, 10),
        );
        expect(await repo.getGoalProperties(query, [])).toEqual([]);
        const page = { ...query, goal: { type: "page" as const, value: "/" } };
        expect(await repo.getGoalProperties(page, ["plan"])).toEqual([]);
      } finally {
        await repo.close();
      }
    },
  );

  it.skipIf(!url)(
    `${type} deletes only the selected website's history before the UTC cutoff`,
    async () => {
      const repo = await createAnalyticsRepository(
        type === "postgresql" ? { type, url } : { type, clickhouseUrl: url },
      );
      const websiteId = randomUUID();
      const other = randomUUID();
      // Links are stamped by the database. Put the kept test visit on the next UTC day.
      const before = new Date(Math.max(Date.now(), dateRange.to.getTime()));
      before.setUTCHours(24, 0, 0, 0);
      const range = { from: dateRange.from, to: before };
      try {
        await repo.insertEvents([
          event(0, "/old", { websiteId, sessionId: randomUUID() }),
          event(0, "/other", { websiteId: other, sessionId: randomUUID() }),
          event(0, "/kept", {
            websiteId,
            sessionId: randomUUID(),
            timestamp: before,
          }),
        ]);
        await repo.linkVisitorIdentity(websiteId, "visitor", "old-account");
        await repo.linkVisitorIdentity(other, "visitor", "other-account");
        await repo.deleteAnalyticsBefore(websiteId, before);
        expect((await repo.getStats({ websiteId, dateRange })).pageviews).toBe(
          0,
        );
        expect(
          (await repo.getVisitors(websiteId, dateRange, 1, 10)).total,
        ).toBe(0);
        expect(
          (await repo.getStats({ websiteId: other, dateRange })).pageviews,
        ).toBe(1);
        const pages = await repo.getBreakdown(
          { websiteId, dateRange: range },
          "url_path",
        );
        expect(pages.data).toMatchObject([{ value: "/kept" }]);
        const kept = await repo.getVisitors(websiteId, range, 1, 10);
        expect(kept.data[0].userId).toBeUndefined();
        const untouched = await repo.getVisitors(other, range, 1, 10);
        expect(untouched.data[0].userId).toBe("other-account");
      } finally {
        await repo.close();
      }
    },
  );

  it.skipIf(!url)(
    `${type} filters pageviews and their complete sessions consistently`,
    async () => {
      const repo = await createAnalyticsRepository(
        type === "postgresql" ? { type, url } : { type, clickhouseUrl: url },
      );
      const websiteId = randomUUID();
      const a = { websiteId, sessionId: randomUUID(), visitorId: "a" };
      const b = { websiteId, sessionId: randomUUID(), visitorId: "b" };
      const query = (...filters: StatsFilter[]) => ({
        websiteId,
        dateRange,
        filters,
      });
      const filter = (
        property: string,
        operator: StatsFilter["operator"],
        value: string,
      ): StatsFilter => ({ property, operator, value });
      const pricing = filter("url_path", "eq", "/pricing");
      const home = filter("entry_page", "eq", "/home");

      try {
        await repo.insertEvents([
          event(0, "/home", a),
          event(60, "/pricing", {
            ...a,
            pageTitle: "Pricing",
            utmSource: "email",
          }),
          event(30, "/about", b),
        ]);
        const visit = {
          visitors: 1,
          pageviews: 1,
          sessions: 1,
          bounceRate: 0,
          avgDuration: 60,
          viewsPerVisit: 2,
        };
        expect(await repo.getStats(query(pricing))).toEqual(visit);
        expect(await repo.getStats(query(home))).toEqual({
          ...visit,
          pageviews: 2,
        });
        expect(await repo.getStats(query(home, pricing))).toEqual(visit);

        const exit = filter("exit_page", "neq", "/about");
        expect(await repo.getStats(query(exit))).toEqual({
          ...visit,
          pageviews: 2,
        });
        const title = filter("page_title", "contains", "ric");
        expect(await repo.getStats(query(title))).toEqual(visit);

        // A visit can start before the range and have a matching pageview inside it.
        const campaign = query(filter("utm_source", "eq", "email"));
        expect(
          await repo.getStats({
            ...campaign,
            dateRange: { from: new Date(start + 10_000), to: dateRange.to },
          }),
        ).toEqual(visit);

        expect(
          (await repo.getTimeSeries(query(home), "hour")).data,
        ).toMatchObject([{ visitors: 1, pageviews: 2, sessions: 1 }]);
        const pages = await repo.getBreakdown(query(home), "url_path");
        expect(pages.data.map((row) => row.value).sort()).toEqual([
          "/home",
          "/pricing",
        ]);
        const entries = await repo.getBreakdown(query(pricing), "entry_page");
        expect(entries.data).toMatchObject([{ value: "/home", visitors: 1 }]);

        const missing = query(filter("url_path", "eq", "/missing"));
        expect(await repo.getStats(missing)).toEqual({
          visitors: 0,
          pageviews: 0,
          sessions: 0,
          bounceRate: 0,
          avgDuration: 0,
          viewsPerVisit: 0,
        });
        expect((await repo.getBreakdown(missing, "exit_page")).data).toEqual(
          [],
        );
        expect((await repo.getTimeSeries(missing, "hour")).data).toEqual([]);

        // A custom event with the same path cannot select an additional visit.
        await repo.insertEvent(
          event(40, "/pricing", { ...b, eventName: "click" }),
        );
        expect(await repo.getStats(query(pricing))).toEqual(visit);
      } finally {
        await repo.close();
      }
    },
  );

  it.skipIf(!url)(
    `${type} measures funnel conversion from the first pageview step`,
    async () => {
      const repo = await createAnalyticsRepository(
        type === "postgresql" ? { type, url } : { type, clickhouseUrl: url },
      );
      const websiteId = randomUUID();
      const query = { websiteId, dateRange, steps: funnelSteps };
      const visitors = Array.from({ length: 10 }, (_, i) => ({
        websiteId,
        visitorId: String(i),
        sessionId: randomUUID(),
      }));
      try {
        await repo.insertEvents([
          ...visitors.map((v) => event(0, "/", v)),
          ...visitors.slice(0, 4).map((v) => event(1, "/pricing", v)),
          ...visitors.slice(0, 3).map((v) => event(2, "/register/form", v)),
          event(3, "/done", { ...visitors[0], eventName: "signup" }),
          event(4, "/pricing", visitors[0]),
          // A custom event on a matching path cannot enter or advance the funnel.
          event(2, "/register/form", { ...visitors[3], eventName: "click" }),
          event(1, "/pricing", { ...visitors[4], eventName: "click" }),
        ]);
        const result = await repo.getFunnelResult(query);
        expect(result.totalVisitors).toBe(4);
        expect(result.convertedVisitors).toBe(1);
        expect(result.overallConversionRate).toBe(25);
        expect(result.steps.map((step) => step.visitors)).toEqual([4, 3, 1]);
      } finally {
        await repo.close();
      }
    },
  );

  it.skipIf(!url)(
    `${type} keeps funnel steps and journeys in the same segment`,
    async () => {
      const repo = await createAnalyticsRepository(
        type === "postgresql" ? { type, url } : { type, clickhouseUrl: url },
      );
      const websiteId = randomUUID();
      const visit = (visitorId: string) => ({
        websiteId,
        visitorId,
        sessionId: randomUUID(),
        deviceType: "mobile",
      });
      const signup = visit("converted");
      const abandoned = visit("abandoned");
      const later = visit("converted");
      const other = visit("abandoned");
      const filters: StatsFilter[] = [
        { property: "channel", operator: "eq", value: "Email" },
        { property: "device_type", operator: "eq", value: "mobile" },
        { property: "url_path", operator: "eq", value: "/pricing" },
      ];
      const segment = { domain: "example.com", filters };
      const range = {
        from: new Date(start + 500),
        to: new Date(start + 1_850_000),
      };
      const query = {
        ...segment,
        websiteId,
        dateRange: range,
        steps: funnelSteps,
      };
      const reached = {
        ...segment,
        funnel: { steps: funnelSteps, step: 2, outcome: "reached" as const },
      };
      const dropped = {
        ...segment,
        funnel: { ...reached.funnel, outcome: "dropped" as const },
      };
      try {
        await repo.insertEvents([
          // Entry is before the range and registration carries no UTM tag.
          ...[
            signup,
            abandoned,
            { ...visit("other-site"), websiteId: randomUUID() },
          ].flatMap((v) => [
            event(0, "/", { ...v, utmMedium: "email" }),
            event(1, "/pricing", v),
            event(2, "/register/form", v),
          ]),
          event(2.1, "/welcome", { ...signup, eventName: "signup" }),
          // A signup in a different, non-matching visit must not advance the funnel.
          event(1800, "/pricing", other),
          event(1801, "/welcome", { ...other, eventName: "signup" }),
          // A later matching visit should not replace the original step visit.
          event(1800, "/pricing", { ...later, utmMedium: "email" }),
          event(1801, "/register", later),
        ]);
        const report = await repo.getFunnelResult(query);
        expect(report.steps.map((s) => s.visitors)).toEqual([2, 2, 1]);
        const list = await repo.getVisitors(
          websiteId,
          range,
          1,
          1,
          undefined,
          reached,
        );
        expect(list.total).toBe(2);
        expect(list.data).toHaveLength(1);
        const lost = await repo.getVisitors(
          websiteId,
          range,
          1,
          10,
          undefined,
          dropped,
        );
        expect(lost.data).toMatchObject([
          { visitorId: "abandoned", totalSessions: 1 },
        ]);
        const search = await repo.getVisitors(
          websiteId,
          range,
          1,
          10,
          "converted",
          dropped,
        );
        expect(search.total).toBe(0);
        const profile = await repo.getVisitorProfile(
          websiteId,
          "converted",
          range,
          reached,
        );
        expect(profile?.recentSessions.map((s) => s.sessionId)).toEqual([
          signup.sessionId,
        ]);
        const sessions = await repo.getVisitorSessions(
          websiteId,
          "abandoned",
          range,
          1,
          dropped,
        );
        expect(sessions.map((s) => s.sessionId)).toEqual([abandoned.sessionId]);
        expect(
          await repo.getVisitorSessions(
            websiteId,
            "converted",
            range,
            1,
            dropped,
          ),
        ).toEqual([]);
      } finally {
        await repo.close();
      }
    },
  );

  it.skipIf(!url)(
    `${type} advances one step per event across visits by the same daily visitor`,
    async () => {
      const repo = await createAnalyticsRepository(
        type === "postgresql" ? { type, url } : { type, clickhouseUrl: url },
      );
      const websiteId = randomUUID();
      const first = { websiteId, sessionId: randomUUID(), eventName: "signup" };
      const second = { ...first, sessionId: randomUUID() };
      const steps = [funnelSteps[2], funnelSteps[2]];
      const range = { from: dateRange.from, to: new Date(start + 1_800_100) };
      try {
        await repo.insertEvents([
          event(0, "/", first),
          event(1800.1, "/", second),
        ]);
        const query = { websiteId, steps, dateRange: range };
        const before = await repo.getFunnelResult({
          ...query,
          dateRange: { from: range.from, to: new Date(range.to.getTime() - 1) },
        });
        expect(before.convertedVisitors).toBe(0);
        const report = await repo.getFunnelResult(query);
        expect(report.convertedVisitors).toBe(1);
        const visits = await repo.getVisitorSessions(
          websiteId,
          "visitor",
          range,
          1,
          {
            funnel: { steps, step: 2, outcome: "reached" },
          },
        );
        expect(visits.map((visit) => visit.sessionId)).toEqual([
          second.sessionId,
        ]);
      } finally {
        await repo.close();
      }
    },
  );

  it.skipIf(!url)(
    `${type} counts only unambiguous accounts across daily visitor IDs`,
    async () => {
      const repo = await createAnalyticsRepository(
        type === "postgresql" ? { type, url } : { type, clickhouseUrl: url },
      );
      const websiteId = String(randomInt(1_000_000_000, 2_000_000_000));
      const range = {
        from: new Date("2025-08-31T23:00:00Z"),
        to: new Date("2025-09-04T00:00:00Z"),
      };
      const view = (visitorId: string, minutes: number, path: string) =>
        event(0, path, {
          websiteId,
          visitorId,
          timestamp: new Date(range.from.getTime() + minutes * 60_000),
          sessionId: `${websiteId}-${visitorId}`,
        });
      try {
        await repo.insertEvents([
          view("first", 59, "/start"),
          view("return", 61, "/home"),
          view("return", 62, "/account"),
          view("phone", 63, "/home"),
          view("anonymous", 64, "/other"),
          view("shared", 3000, "/other"),
          { ...view("event", 3001, "/other"), eventName: "click" },
        ]);
        for (const id of ["first", "return", "phone", "shared", "event"]) {
          await repo.linkVisitorIdentity(websiteId, id, "alice");
        }
        await repo.linkVisitorIdentity(websiteId, "return", "alice");
        await repo.linkVisitorIdentity(websiteId, "shared", "bob");
        await repo.linkVisitorIdentity(randomUUID(), "first", "another-site");

        const query = {
          websiteId,
          dateRange: range,
          granularity: "day" as const,
        };
        // Sunday to Monday also crosses the UTC month boundary.
        for (const granularity of ["day", "week", "month"] as const) {
          const result = await repo.getRetention({ ...query, granularity });
          expect(result.cohorts).toHaveLength(1);
          expect(result.cohorts[0].retention).toEqual([
            { period: 0, visitors: 1, percentage: 100 },
            { period: 1, visitors: 1, percentage: 100 },
          ]);
        }
        const filtered = await repo.getRetention({
          ...query,
          filters: [
            { property: "url_path", operator: "eq", value: "/account" },
            { property: "entry_page", operator: "eq", value: "/home" },
          ],
        });
        expect(filtered.cohorts.map((c) => c.date)).toEqual([
          "2025-09-01T00:00:00.000Z",
        ]);
        expect(filtered.cohorts[0].lastPeriod).toBe(3);
        const noMatchingSession = await repo.getRetention({
          ...query,
          filters: [
            { property: "url_path", operator: "eq", value: "/account" },
            { property: "entry_page", operator: "eq", value: "/start" },
          ],
        });
        expect(noMatchingSession.cohorts).toEqual([]);
        const excluded = await repo.getRetention({
          ...query,
          filters: [{ property: "url_path", operator: "eq", value: "/other" }],
        });
        expect(excluded.cohorts).toEqual([]);

        const visitors = await repo.getVisitors(websiteId, range, 1, 20);
        expect(
          visitors.data.find((v) => v.visitorId === "shared")?.userId,
        ).toBeUndefined();
        const shared = await repo.getVisitorProfile(websiteId, "shared", range);
        expect(shared?.visitor.totalSessions).toBe(1);
        expect(shared?.visitor.userId).toBeUndefined();
        const alice = await repo.getVisitorSessions(websiteId, "first", range);
        expect(alice).toHaveLength(4);
        expect(alice.map((s) => s.sessionId)).not.toContain(
          `${websiteId}-shared`,
        );
      } finally {
        await repo.close();
      }
    },
  );

  it.skipIf(!url)(
    `${type} reports complete sessions across out-of-order flushes`,
    async () => {
      const repo = await createAnalyticsRepository(
        type === "postgresql" ? { type, url } : { type, clickhouseUrl: url },
      );
      const websiteId = String(randomInt(1_000_000_000, 2_000_000_000));
      const visit = { websiteId, sessionId: randomUUID() };
      const query = { websiteId, dateRange };
      try {
        await repo.insertEvent(event(20.1, "/end", visit));
        expect((await repo.getStats(query)).bounceRate).toBe(1);

        await repo.insertEvents([
          event(0.95, "/clicked", { ...visit, eventName: "click" }),
          event(0.9, "/home", {
            ...visit,
            referrerDomain: "example.org",
            utmSource: "email",
          }),
          event(5, "/other", {
            websiteId,
            visitorId: "other",
            sessionId: randomUUID(),
          }),
        ]);
        expect(await repo.getStats(query)).toMatchObject({
          visitors: 2,
          sessions: 2,
          pageviews: 3,
          bounceRate: 0.5,
          avgDuration: 9.5,
          viewsPerVisit: 1.5,
        });
        for (const [property, value] of [
          ["entry_page", "/home"],
          ["exit_page", "/end"],
        ] as const) {
          const { data } = await repo.getBreakdown(query, property);
          expect(data).toContainEqual(
            expect.objectContaining({ value, visitors: 1 }),
          );
        }
        expect(
          (await repo.getVisitors(websiteId, dateRange, 1, 10)).total,
        ).toBe(2);
        const profile = await repo.getVisitorProfile(
          websiteId,
          "visitor",
          dateRange,
        );
        expect(profile?.recentSessions).toHaveLength(1);
        expect(
          profile?.recentSessions[0].steps.map((step) => step.urlPath),
        ).toEqual(["/home", "/clicked", "/end"]);
        expect(profile?.recentSessions[0]).toMatchObject({
          entryPage: "/home",
          exitPage: "/end",
          duration: 19,
          pageviews: 2,
          events: 1,
          isBounce: false,
          referrerDomain: "example.org",
          utmSource: "email",
        });

        // A visit with activity in the report includes its later events.
        await repo.insertEvent(event(90.9, "/done", visit));
        const sessions = await repo.getVisitorSessions(
          websiteId,
          "visitor",
          dateRange,
        );
        expect(sessions).toHaveLength(1);
        expect(sessions[0]).toMatchObject({
          entryPage: "/home",
          exitPage: "/done",
          duration: 90,
          pageviews: 3,
          events: 1,
          utmSource: "email",
        });
      } finally {
        await repo.close();
      }
    },
  );
}

it.skipIf(!process.env.TEST_POSTGRES_URL)(
  "applies channel filters consistently after a session record expires",
  async () => {
    const repo = await createAnalyticsRepository({
      type: "postgresql",
      url: process.env.TEST_POSTGRES_URL,
    });
    const websiteId = randomUUID();
    const visit = { websiteId, sessionId: randomUUID() };
    const query = {
      websiteId,
      dateRange,
      domain: "example.com",
      goal: { type: "event" as const, value: "signup" },
    };
    try {
      await repo.insertEvents([
        event(0, "/", visit),
        event(1, "/pricing", visit),
        event(2, "/pricing", {
          ...visit,
          eventName: "signup",
          customData: { plan: "pro" },
        }),
      ]);
      // The session expires by start time, leaving the last two events.
      await repo.deleteAnalyticsBefore(websiteId, new Date(start + 500));
      expect(await repo.getGoalSessions(query)).toEqual([]);
      expect((await repo.getGoalReport(query)).summary).toMatchObject({
        sessions: 1,
        completions: 1,
      });

      const direct = {
        ...query,
        filters: [
          {
            property: "channel",
            operator: "eq" as const,
            value: "Direct / unknown",
          },
        ],
      };
      expect((await repo.getStats(direct)).sessions).toBe(0);
      expect((await repo.getGoalReport(direct)).summary.sessions).toBe(0);
      expect(await repo.getGoalProperties(direct, ["plan"])).toEqual([]);
      const steps = [funnelSteps[0], funnelSteps[2]];
      expect(
        (await repo.getFunnelResult({ ...query, steps })).totalVisitors,
      ).toBe(0);
    } finally {
      await repo.close();
    }
  },
);

it.skipIf(!process.env.TEST_POSTGRES_URL)(
  "writes a full retry buffer without exceeding PostgreSQL statement limits",
  async () => {
    const repo = await createAnalyticsRepository({
      type: "postgresql",
      url: process.env.TEST_POSTGRES_URL,
    });
    const websiteId = randomUUID();
    const batch = Array.from({ length: 10_000 }, (_, i) =>
      event(i / 1000, "/", {
        websiteId,
        sessionId: `${websiteId}-${i % 5000}`,
      }),
    );
    try {
      await repo.insertEvents(batch);
      expect(await repo.getStats({ websiteId, dateRange })).toMatchObject({
        sessions: 5000,
        pageviews: 10_000,
        viewsPerVisit: 2,
        avgDuration: 5,
      });
    } finally {
      await repo.close();
    }
  },
);
