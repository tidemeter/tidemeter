import type { Payload } from "payload";
import { z } from "zod";
import { goalSchema } from "../goal";

export const notificationGoals = z
  .array(goalSchema)
  .max(5)
  .refine((goals) => {
    const keys = goals.map(({ type, value }) => `${type}:${value}`);
    return new Set(keys).size === goals.length;
  });

export const reportSettingsSchema = z.strictObject({
  weekly: z.boolean(),
  goals: notificationGoals,
});

export type ReportSettings = z.infer<typeof reportSettingsSchema>;

const day = 86_400_000;
const deliveryHour = 8 * 60 * 60 * 1000;

// The most recent Monday delivery covers the seven complete days before it.
export function weeklySchedule(now: Date) {
  const end = new Date(now.getTime() - deliveryHour);
  end.setUTCHours(0, 0, 0, 0);
  end.setUTCDate(end.getUTCDate() - ((end.getUTCDay() + 6) % 7));
  return {
    from: new Date(end.getTime() - 7 * day),
    to: new Date(end.getTime() - 1),
    next: new Date(end.getTime() + 7 * day + deliveryHour),
  };
}

export async function readReportSettings(
  payload: Payload,
  userId: number,
  websiteId: number,
): Promise<ReportSettings> {
  const { docs } = await payload.find({
    collection: "report-subscriptions",
    where: { user: { equals: userId }, website: { equals: websiteId } },
    depth: 0,
    limit: 1,
  });
  const row = docs[0];
  return {
    weekly: !!row?.weeklyAt,
    goals: notificationGoals.parse(row?.goals ?? []),
  };
}

export async function saveReportSettings(
  payload: Payload,
  userId: number,
  websiteId: number,
  { weekly, goals }: ReportSettings,
) {
  const { pool } = payload.db;
  if (!weekly && !goals.length) {
    await pool.query(
      "DELETE FROM report_subscriptions WHERE user_id = $1 AND website_id = $2",
      [userId, websiteId],
    );
    return;
  }

  // One subscription per account and site. A second save must not rewind the
  // worker's progress or include events from before a goal was selected.
  const now = new Date();
  await pool.query(
    `INSERT INTO report_subscriptions (user_id, website_id, weekly_at, goals, alerts_through)
     VALUES ($1, $2, $3, $4, $5)
     ON CONFLICT (user_id, website_id) DO UPDATE SET
       weekly_at = CASE WHEN excluded.weekly_at IS NOT NULL
         THEN coalesce(report_subscriptions.weekly_at, excluded.weekly_at) END,
       alerts_through = CASE WHEN report_subscriptions.goals = excluded.goals
         THEN report_subscriptions.alerts_through ELSE excluded.alerts_through END,
       goals = excluded.goals, updated_at = now()`,
    [
      userId,
      websiteId,
      weekly ? weeklySchedule(now).next : null,
      JSON.stringify(goals),
      goals.length ? now : null,
    ],
  );
}
