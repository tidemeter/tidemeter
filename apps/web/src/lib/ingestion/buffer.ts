import type { PageEvent } from "@tidemeter/analytics";
import { getAnalyticsRepository } from "@/lib/analytics";
import { assignSessions, type BufferedEvent } from "./sessions";

const FLUSH_SIZE = 100;
const FLUSH_INTERVAL_MS = 5000;
const MAX_BUFFER_SIZE = 10_000;

class EventBuffer {
  private buffer: BufferedEvent[] = [];
  private timer: ReturnType<typeof setInterval> | null = null;
  private flushing: Promise<void> | null = null;

  add(event: Omit<PageEvent, "sessionId">): void {
    if (!this.timer) this.startTimer();
    this.buffer.push(event);
    if (this.buffer.length >= FLUSH_SIZE) {
      this.flush();
    }
  }

  private startTimer(): void {
    process.on("SIGTERM", () => this.flush());
    process.on("SIGINT", () => this.flush());
    this.timer = setInterval(() => {
      if (this.buffer.length > 0) {
        this.flush();
      }
    }, FLUSH_INTERVAL_MS);

    this.timer.unref();
  }

  async discardBefore(websiteId: string | null, cutoff: Date) {
    // Let pending inserts finish or requeue their rows before filtering retries.
    while (this.flushing) await this.flushing;
    this.buffer = this.buffer.filter(
      (event) =>
        event.timestamp >= cutoff ||
        (websiteId !== null && event.websiteId !== websiteId),
    );
  }

  async flush(): Promise<void> {
    if (this.flushing) return this.flushing;
    if (!this.buffer.length) return;
    const events = this.buffer;
    this.buffer = [];
    this.flushing = this.write(events);
    try {
      await this.flushing;
    } finally {
      this.flushing = null;
    }
  }

  private async write(events: BufferedEvent[]) {
    try {
      const repo = await getAnalyticsRepository();
      const assigned = await assignSessions(events);
      await repo.insertEvents(assigned);
    } catch {
      // Database errors can include the entire failed row.
      console.error(`[EventBuffer] Failed to flush ${events.length} events`);
      // Put events back in buffer for retry, but cap to prevent OOM
      this.buffer.unshift(...events);
      if (this.buffer.length > MAX_BUFFER_SIZE) {
        const dropped = this.buffer.length - MAX_BUFFER_SIZE;
        this.buffer = this.buffer.slice(0, MAX_BUFFER_SIZE);
        console.warn(
          `[EventBuffer] Dropped ${dropped} newest events (buffer full)`,
        );
      }
    }
  }
}

// Next.js may load collection and dashboard routes in separate module bundles.
const runtime = globalThis as typeof globalThis & {
  tideMeterEventBuffer?: EventBuffer;
};
export const eventBuffer = (runtime.tideMeterEventBuffer ??= new EventBuffer());
