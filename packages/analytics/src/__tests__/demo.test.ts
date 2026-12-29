import { randomUUID } from "node:crypto";
import postgres from "postgres";
import { expect, it } from "vitest";
import {
  backfillDemoSignupPlans,
  hasAnalyticsData,
  refreshDemoDates,
  seedAnalyticsData,
} from "../seed-helpers";

const url = process.env.TEST_POSTGRES_URL;

it.skipIf(!url)("only fills empty signup data on the demo site", async () => {
  const sql = postgres(url!);
  const site = randomUUID();
  const other = randomUUID();
  try {
    const signup = {
      website_id: site,
      visitor_id: "visitor",
      event_name: "signup",
      custom_data: null,
    };
    await seedAnalyticsData(url!, {
      websiteId: site,
      events: [
        { ...signup, session_id: "1" },
        { ...signup, session_id: "2", custom_data: { plan: "custom" } },
        { ...signup, session_id: "3", event_name: "pageview" },
        { ...signup, session_id: "4", website_id: other },
      ],
      sessions: [],
      identityLinks: [],
    });
    await backfillDemoSignupPlans(url!, site);
    await backfillDemoSignupPlans(url!, site);
    const rows = await sql`SELECT custom_data FROM analytics.page_events
      WHERE website_id IN (${site}, ${other}) ORDER BY session_id`;
    expect(rows.map((row) => row.custom_data)).toEqual([
      { plan: expect.stringMatching(/^(free|pro|team)$/) },
      { plan: "custom" },
      null,
      null,
    ]);
  } finally {
    await sql`DELETE FROM analytics.page_events WHERE website_id IN (${site}, ${other})`;
    await sql.end();
  }
});

it.skipIf(!url)("rolls back sample events if a later batch fails", async () => {
  const websiteId = randomUUID();
  const session = {
    id: randomUUID(),
    website_id: websiteId,
    visitor_id: "visitor",
  };
  await expect(
    seedAnalyticsData(url!, {
      websiteId,
      events: [
        {
          website_id: websiteId,
          session_id: session.id,
          visitor_id: "visitor",
        },
      ],
      sessions: [session, session],
      identityLinks: [],
    }),
  ).rejects.toMatchObject({ code: "23505" });
  expect(await hasAnalyticsData(url!, websiteId)).toBe(false);
});

it.skipIf(!url)(
  "keeps a year-old sample current without changing other sites or duplicating visits",
  async () => {
    const sql = postgres(url!);
    const site = randomUUID();
    const other = randomUUID();
    const end = new Date(Date.now() - 366 * 86_400_000);
    const start = new Date(end.getTime() - 60_000);
    try {
      await sql`INSERT INTO analytics.page_events (website_id, session_id, visitor_id, timestamp)
      VALUES (${site}, ${site}, 'visitor', ${start}), (${site}, ${site}, 'visitor', ${end}),
             (${other}, ${other}, 'visitor', ${end})`;
      await sql`INSERT INTO analytics.sessions (id, website_id, visitor_id, started_at, ended_at)
      VALUES (${site}, ${site}, 'visitor', ${start}, ${end})`;
      await sql`INSERT INTO analytics.visitor_identities (website_id, visitor_id, user_id, linked_at)
      VALUES (${site}, 'visitor', 'user', ${end})`;

      await Promise.all([
        refreshDemoDates(url!, site),
        refreshDemoDates(url!, site),
      ]);
      const [session] =
        await sql`SELECT started_at, ended_at FROM analytics.sessions WHERE website_id = ${site}`;
      expect(Date.now() - session.ended_at.getTime()).toBeLessThan(60_000);
      expect(session.ended_at - session.started_at).toBe(60_000);

      await refreshDemoDates(url!, site);
      const events =
        await sql`SELECT timestamp FROM analytics.page_events WHERE website_id = ${site} ORDER BY timestamp`;
      expect(events.map((event) => event.timestamp)).toEqual([
        session.started_at,
        session.ended_at,
      ]);
      const [identity] =
        await sql`SELECT linked_at FROM analytics.visitor_identities WHERE website_id = ${site}`;
      expect(identity.linked_at).toEqual(session.ended_at);
      const [unrelated] =
        await sql`SELECT timestamp FROM analytics.page_events WHERE website_id = ${other}`;
      expect(unrelated.timestamp).toEqual(end);
    } finally {
      await sql`DELETE FROM analytics.visitor_identities WHERE website_id = ${site}`;
      await sql`DELETE FROM analytics.sessions WHERE website_id = ${site}`;
      await sql`DELETE FROM analytics.page_events WHERE website_id IN (${site}, ${other})`;
      await sql.end();
    }
  },
);
