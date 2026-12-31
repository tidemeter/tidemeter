import { getAnalyticsRepository } from "./analytics";
import { eventBuffer } from "./ingestion/buffer";
import { deleteSessionStateBefore } from "./ingestion/sessions";

const day = 86_400_000;
let timer: ReturnType<typeof setInterval> | undefined;

export async function deleteAnalyticsBefore(
  websiteId: string | null,
  cutoff: Date,
) {
  const repo = await getAnalyticsRepository();
  await eventBuffer.discardBefore(websiteId, cutoff);
  await deleteSessionStateBefore(websiteId, cutoff);
  await repo.deleteAnalyticsBefore(websiteId, cutoff);
}

// Sessions end at UTC midnight even when a visitor remains active.
export function startAnalyticsExpiry() {
  const setting = process.env.ANALYTICS_RETENTION_DAYS;
  if (!setting || timer) return;
  const days = Number(setting);
  if (!/^\d+$/.test(setting) || days < 1 || days > 36500) {
    throw new Error(
      "ANALYTICS_RETENTION_DAYS must be an integer from 1 to 36500",
    );
  }

  async function expire() {
    const cutoff = new Date();
    cutoff.setUTCHours(0, 0, 0, 0);
    cutoff.setUTCDate(cutoff.getUTCDate() - days);
    if (cutoff.getTime() <= 0) return;
    try {
      await deleteAnalyticsBefore(null, cutoff);
    } catch {
      console.error(
        "[analytics] History cleanup failed. Check database permissions.",
      );
    }
  }

  timer = setInterval(expire, day);
  timer.unref();
  void expire();
}
