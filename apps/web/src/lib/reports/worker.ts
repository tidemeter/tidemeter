import type { Payload } from "payload";
import type { ReportSubscription, Website } from "@/payload-types";
import { getAnalyticsRepository } from "../analytics";
import { emailConfigured } from "../email";
import { getWebsitePermissions } from "../website-access";
import { goalMessage, weeklyMessage } from "./messages";
import { notificationGoals, weeklySchedule } from "./settings";

const minute = 60_000;
const alertWindow = 5 * minute;

// Look up the current recipient and check their access after the analytics
// queries. A subscription must never act as a permanent grant of access.
async function recipient(payload: Payload, id: number) {
  const current = await payload.findByID({
    collection: "report-subscriptions",
    id,
    depth: 1,
    disableErrors: true,
  });
  if (!current) return;
  const { user, website } = current;
  if (typeof user !== "object" || typeof website !== "object") return;
  if (
    website.isActive &&
    (await getWebsitePermissions(payload, user, website))
  ) {
    return user.email;
  }
}

async function deliver(
  payload: Payload,
  row: Omit<ReportSubscription, "user">,
  column: "weekly_at" | "alerts_through",
  next: Date,
  compose: (site: Website) => Promise<{ subject: string; text: string } | null>,
) {
  try {
    if (typeof row.website === "number") return;
    const message = row.website.isActive ? await compose(row.website) : null;
    const to = message && (await recipient(payload, row.id));

    // Advance even for empty windows and inactive sites. Only one replica can
    // claim a period, and an edit or unsubscribe invalidates the pending send.
    const previous = column === "weekly_at" ? row.weeklyAt : row.alertsThrough;
    const result = await payload.db.pool.query(
      `UPDATE report_subscriptions SET ${column} = $1
       WHERE id = $2 AND ${column} = $3 AND updated_at = $4`,
      [next, row.id, previous, row.updatedAt],
    );
    if (result.rowCount === 1 && message && to) {
      await payload.sendEmail({ to, ...message });
    }
  } catch {
    // Don't log provider responses or SQL parameters. Other deliveries can proceed.
    console.error("[reports] Could not process a report delivery.");
  }
}

export async function runReports(payload: Payload, now = new Date()) {
  // Leave one minute for buffered events to reach either analytics database.
  const cutoff = new Date(
    Math.floor((now.getTime() - minute) / alertWindow) * alertWindow,
  );
  const { docs } = await payload.find({
    collection: "report-subscriptions",
    where: {
      or: [
        { weeklyAt: { less_than_equal: now.toISOString() } },
        { alertsThrough: { less_than: cutoff.toISOString() } },
      ],
    },
    select: { user: false },
    depth: 1,
    pagination: false,
  });
  const { from, to, next } = weeklySchedule(now);
  for (const row of docs) {
    if (row.alertsThrough && new Date(row.alertsThrough) < cutoff) {
      const range = {
        from: new Date(row.alertsThrough),
        to: new Date(cutoff.getTime() - 1),
      };
      await deliver(payload, row, "alerts_through", cutoff, async (site) =>
        goalMessage(
          await getAnalyticsRepository(),
          site,
          range,
          notificationGoals.parse(row.goals),
        ),
      );
    }
    if (row.weeklyAt && new Date(row.weeklyAt) <= now) {
      await deliver(payload, row, "weekly_at", next, async (site) =>
        weeklyMessage(await getAnalyticsRepository(), site, { from, to }),
      );
    }
  }
}

let timer: ReturnType<typeof setTimeout> | undefined;

export function startReports(payload: Payload) {
  if (!emailConfigured() || timer) return;

  async function check() {
    try {
      await runReports(payload);
    } catch {
      console.error("[reports] Could not load scheduled reports.");
    }
    timer = setTimeout(check, minute);
    timer.unref();
  }

  timer = setTimeout(check, 0);
  timer.unref();
}
