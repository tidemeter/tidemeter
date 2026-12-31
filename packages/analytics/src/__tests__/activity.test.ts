import { randomBytes, randomUUID } from "node:crypto";
import postgres from "postgres";
import { expect, it } from "vitest";

const url = process.env.TEST_POSTGRES_URL;

it.skipIf(!url)(
  "shares visits across replicas and expires them after 30 idle minutes",
  async () => {
    const sql = postgres(url!);
    const site = randomUUID();
    const otherSite = randomUUID();
    const visitor = randomBytes(8).toString("hex");

    async function hit(time: string, website = site, user = visitor) {
      const at = new Date(`2026-01-01T${time}Z`);
      const candidate = randomBytes(8).toString("hex");
      const [row] = await sql`
        SELECT analytics.record_activity(${website}, ${user}, ${at}, ${candidate}) AS id
      `;
      return row.id;
    }

    try {
      const [first, concurrent] = await Promise.all([
        hit("10:29:00"),
        hit("10:29:01"),
      ]);
      expect(concurrent).toBe(first);
      expect(await hit("10:31:00")).toBe(first);
      expect(await hit("11:00:59.999")).toBe(first);
      expect(await hit("11:25:00")).toBe(first);

      // A delayed batch must not rewind the idle timer.
      expect(await hit("10:30:00")).toBe(first);
      expect(await hit("11:54:59")).toBe(first);

      // Exactly 30 minutes idle starts a new session.
      const second = await hit("12:24:59");
      expect(second).not.toBe(first);
      expect(await hit("12:25:00")).toBe(second);
      expect(await hit("10:42:00")).toBe(first);
      expect(await hit("12:56:00")).not.toBe(second);
      expect(await hit("10:29:00", otherSite)).not.toBe(first);
      expect(await hit("10:29:00", site, "other-visitor")).not.toBe(first);

      // A late event between two saved visits must not steal the next hit.
      const oldVisit = await hit("15:00:00");
      const newVisit = await hit("15:30:01");
      expect(newVisit).not.toBe(oldVisit);
      expect(await hit("15:29:59")).toBe(oldVisit);
      expect(await hit("15:31:00")).toBe(newVisit);
    } finally {
      await sql`DELETE FROM analytics.active_sessions WHERE website_id IN (${site}, ${otherSite})`;
      await sql.end();
    }
  },
);
