import postgres from "postgres";

export interface SeedAnalyticsInput {
  websiteId: string;
  events: Record<string, unknown>[];
  sessions: Record<string, unknown>[];
  identityLinks: Record<string, unknown>[];
}

/**
 * Check if analytics data already exists for a website.
 */
export async function hasAnalyticsData(
  databaseUrl: string,
  websiteId: string,
): Promise<boolean> {
  const sql = postgres(databaseUrl, { onnotice: () => {} });
  try {
    const rows = await sql`
      SELECT count(*)::int as cnt FROM analytics.page_events
      WHERE website_id = ${websiteId}
    `;
    return rows[0].cnt > 0;
  } finally {
    await sql.end();
  }
}

/** Give older demo signups a consistent sample plan per visitor, once. */
export async function backfillDemoSignupPlans(
  databaseUrl: string,
  websiteId: string,
) {
  const sql = postgres(databaseUrl);
  try {
    await sql`
      UPDATE analytics.page_events
      SET custom_data = jsonb_build_object('plan', CASE abs(hashtext(visitor_id) % 3)
        WHEN 0 THEN 'free'
        WHEN 1 THEN 'pro'
        ELSE 'team'
      END)
      WHERE website_id = ${websiteId} AND event_name = 'signup' AND custom_data IS NULL
    `;
  } finally {
    await sql.end();
  }
}

/** Move the sample history together so session lengths and return visits stay intact. */
export async function refreshDemoDates(databaseUrl: string, websiteId: string) {
  const sql = postgres(databaseUrl, { max: 1 });
  try {
    await sql.begin(async (tx) => {
      // Two replicas may serve the first visit of the day at the same time.
      await tx`SELECT pg_advisory_xact_lock(hashtext('tidemeter-demo'), hashtext(${websiteId}))`;
      const [{ latest }] = await tx<{ latest: Date | null }[]>`
        SELECT max(timestamp) AS latest FROM analytics.page_events
        WHERE website_id = ${websiteId}
      `;
      const now = Date.now();
      const startOfDay = new Date(now).setUTCHours(0, 0, 0, 0);
      if (!latest || latest.getTime() >= startOfDay) return;

      const shift = tx`${now - latest.getTime()}::bigint * interval '1 millisecond'`;
      await tx`UPDATE analytics.page_events
        SET timestamp = timestamp + (${shift}) WHERE website_id = ${websiteId}`;
      await tx`UPDATE analytics.sessions
        SET started_at = started_at + (${shift}), ended_at = ended_at + (${shift})
        WHERE website_id = ${websiteId}`;
      await tx`UPDATE analytics.visitor_identities
        SET linked_at = linked_at + (${shift}) WHERE website_id = ${websiteId}`;
    });
  } finally {
    await sql.end();
  }
}

/**
 * Bulk-insert demo/seed analytics data (events, sessions, identity links).
 */
export async function seedAnalyticsData(
  databaseUrl: string,
  input: SeedAnalyticsInput,
): Promise<{ events: number; sessions: number; identityLinks: number }> {
  const sql = postgres(databaseUrl, { onnotice: () => {} });
  try {
    // A partial insert would make the next startup skip the rest of the seed.
    await sql.begin(async (tx) => {
      const BATCH = 100;
      for (let i = 0; i < input.events.length; i += BATCH) {
        await tx`INSERT INTO analytics.page_events ${tx(input.events.slice(i, i + BATCH))}`;
      }
      for (let i = 0; i < input.sessions.length; i += BATCH) {
        await tx`INSERT INTO analytics.sessions ${tx(input.sessions.slice(i, i + BATCH))}`;
      }
      if (input.identityLinks.length > 0) {
        await tx`INSERT INTO analytics.visitor_identities ${tx(input.identityLinks)}`;
      }
    });
    return {
      events: input.events.length,
      sessions: input.sessions.length,
      identityLinks: input.identityLinks.length,
    };
  } finally {
    await sql.end();
  }
}
