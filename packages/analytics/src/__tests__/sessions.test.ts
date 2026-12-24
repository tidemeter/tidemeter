import { randomInt, randomUUID } from "node:crypto";
import { describe, expect, it } from "vitest";
import { summarizeSessions } from "../adapters/postgres";
import { createAnalyticsRepository } from "../factory";
import type { PageEvent } from "../types";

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

// Opt in with an isolated analytics database initialized with the regular schema.
const databases = [
  { type: "postgresql", url: process.env.TEST_POSTGRES_URL },
  { type: "clickhouse", url: process.env.TEST_CLICKHOUSE_URL },
] as const;

for (const { type, url } of databases) {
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

        // The report selects visits by start time, including their later events.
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
