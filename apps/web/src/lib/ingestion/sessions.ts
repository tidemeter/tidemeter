import { randomBytes } from "node:crypto";
import type { PageEvent } from "@tidemeter/analytics";
import { getPayload } from "payload";

// Bound the number of simultaneous advisory locks when retrying a large flush.
const SESSION_BATCH_SIZE = 500;

export type BufferedEvent = Omit<PageEvent, "sessionId"> & {
  sessionId?: string;
};

async function getSessionPool() {
  // Payload config starts the cleanup timer, so load it only at query time.
  const { default: config } = await import("@payload-config");
  const payload = await getPayload({ config });
  return payload.db.pool;
}

// Both storage engines share the app database for session assignment. Send
// only the site, daily visitor hash and event time, never the full event.
export async function assignSessions(
  events: BufferedEvent[],
): Promise<PageEvent[]> {
  const pending = events.filter((event) => !event.sessionId);
  for (let start = 0; start < pending.length; start += SESSION_BATCH_SIZE) {
    const batch = pending.slice(start, start + SESSION_BATCH_SIZE);
    const activity = batch.map(({ websiteId, visitorId, timestamp }, index) => ({
      event_index: index,
      site: websiteId,
      visitor: visitorId,
      at_time: timestamp,
      candidate: randomBytes(8).toString("hex"),
    }));

    // Lock visitors in a consistent order across replicas and process each
    // visitor's events chronologically. Preserve the original buffer order.
    const pool = await getSessionPool();
    const { rows } = await pool.query<{
      event_index: number;
      session_id: string;
    }>(
      `SELECT event_index,
              analytics.record_activity(site, visitor, at_time, candidate) AS session_id
       FROM jsonb_to_recordset($1::jsonb) AS activity(
         event_index int, site varchar, visitor varchar,
         at_time timestamptz, candidate varchar
       )
       ORDER BY site, visitor, at_time, event_index`,
      [JSON.stringify(activity)],
    );

    // Keep resolved IDs on the queued events if the subsequent write fails.
    for (const row of rows) batch[row.event_index].sessionId = row.session_id;
  }

  if (!events.every((event): event is PageEvent => !!event.sessionId)) {
    throw new Error("Missing session ID");
  }
  return events;
}

export async function deleteSessionStateBefore(
  websiteId: string | null,
  cutoff: Date,
) {
  const pool = await getSessionPool();
  await pool.query(
    `DELETE FROM analytics.active_sessions
     WHERE last_seen_at < $1 AND ($2::varchar IS NULL OR website_id = $2)`,
    [cutoff, websiteId],
  );
}

let timer: ReturnType<typeof setInterval> | undefined;

export function startSessionCleanup() {
  if (timer) return;
  async function cleanup() {
    try {
      // Allow an extra half hour for delayed flushes and retries, even when
      // analytics history retention is disabled.
      await deleteSessionStateBefore(null, new Date(Date.now() - 60 * 60_000));
      const pool = await getSessionPool();
      await pool.query(
        "DELETE FROM analytics.tracking_tests WHERE expires_at <= now()",
      );
    } catch {
      console.error(
        "[analytics] Could not remove expired sessions or tracking tests.",
      );
    }
  }
  timer = setInterval(cleanup, 30 * 60_000);
  timer.unref();
  void cleanup();
}
