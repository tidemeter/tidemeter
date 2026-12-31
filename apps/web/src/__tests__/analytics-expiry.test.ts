import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { DELETE } from "@/app/api/dashboard/websites/[publicId]/history/route";
import { startAnalyticsExpiry } from "@/lib/analytics-expiry";
import { eventBuffer } from "@/lib/ingestion/buffer";
import { processEvent } from "@/lib/ingestion/processor";

const mocks = vi.hoisted(() => ({
  remove: vi.fn(),
  find: vi.fn(),
  insert: vi.fn(),
  query: vi.fn(),
}));
vi.mock("@payload-config", () => ({ default: {} }));
vi.mock("payload", () => ({
  getPayload: () => ({
    find: mocks.find,
    db: { pool: { query: mocks.query } },
  }),
}));
vi.mock("@/lib/dashboard", () => ({
  getDashboardUser: () => ({ id: 8, roles: ["user"] }),
}));
vi.mock("@/lib/analytics", () => ({
  getAnalyticsRepository: () => ({
    deleteAnalyticsBefore: mocks.remove,
    insertEvents: mocks.insert,
  }),
}));

function visit(websiteId: string, url: string) {
  return processEvent({
    websiteId,
    originHost: "example.com",
    url,
    ip: "192.0.2.1",
    userAgent: "Mozilla/5.0",
    referrer: "",
    title: "",
    screen: "",
    language: "en",
    name: "pageview",
  });
}

function remove(before: string, confirm = true) {
  return DELETE(
    new Request("https://example.com/api/dashboard/websites/abc/history", {
      method: "DELETE",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ before, confirm }),
    }),
    { params: Promise.resolve({ publicId: "abc" }) },
  );
}

beforeEach(() => {
  mocks.query.mockImplementation((sql: string, [data]: [string]) => {
    if (sql.startsWith("DELETE")) return;
    const records: { event_index: number; candidate: string }[] =
      JSON.parse(data);
    const rows = records.map(({ event_index, candidate }) => ({
      event_index,
      session_id: candidate,
    }));
    return { rows };
  });
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllEnvs();
  vi.resetAllMocks();
});

it("requires explicit confirmation and a real UTC date, and scopes deletion to the authorized site", async () => {
  vi.stubEnv("DEMO_MODE", "false");
  mocks.find.mockResolvedValue({ docs: [{ id: 99, createdBy: 8 }] });
  expect((await remove("2025-02-29")).status).toBe(400);
  expect((await remove("2999-01-01")).status).toBe(400);
  expect((await remove("2025-01-02", false)).status).toBe(400);
  expect(mocks.remove).not.toHaveBeenCalled();
  expect((await remove("2025-01-02")).status).toBe(204);
  expect(mocks.remove).toHaveBeenCalledWith(
    "99",
    new Date("2025-01-02T00:00:00Z"),
  );
  expect(mocks.query).toHaveBeenCalledWith(
    expect.stringContaining("DELETE FROM analytics.active_sessions"),
    [new Date("2025-01-02T00:00:00Z"), "99"],
  );
});

it("rejects demo writes and requires team ownership even for the original creator", async () => {
  vi.stubEnv("DEMO_MODE", "true");
  expect((await remove("2025-01-02")).status).toBe(403);
  expect(mocks.find).not.toHaveBeenCalled();
  vi.stubEnv("DEMO_MODE", "false");
  mocks.find
    .mockResolvedValueOnce({ docs: [{ id: 99, createdBy: 8, team: 42 }] })
    .mockResolvedValueOnce({ docs: [{ role: "admin" }] });
  expect((await remove("2025-01-02")).status).toBe(403);
  expect(mocks.find.mock.calls[1][0].where.and).toEqual([
    { team: { equals: 42 } },
    { user: { equals: 8 } },
  ]);
  expect(mocks.remove).not.toHaveBeenCalled();
});

it("keeps other sites and visits at the exact cutoff when discarding queued history", async () => {
  vi.stubEnv("DEMO_MODE", "false");
  mocks.find.mockResolvedValue({ docs: [{ id: 99, createdBy: 8 }] });
  vi.useFakeTimers();
  vi.setSystemTime(new Date("2026-03-02T23:59:59Z"));
  await visit("99", "/old");
  await visit("42", "/other");
  vi.setSystemTime(new Date("2026-03-03T00:00:00Z"));
  await visit("99", "/new");
  expect((await remove("2026-03-03")).status).toBe(204);
  await eventBuffer.flush();
  expect(mocks.insert).toHaveBeenCalledOnce();
  expect(mocks.insert.mock.calls[0][0]).toMatchObject([
    { urlPath: "/other" },
    { urlPath: "/new" },
  ]);
});

it("waits for a running flush and removes failed rows before retrying", async () => {
  vi.stubEnv("DEMO_MODE", "false");
  mocks.find.mockResolvedValue({ docs: [{ id: 99, createdBy: 8 }] });
  vi.useFakeTimers();
  vi.setSystemTime(new Date("2026-03-02T23:59:59Z"));
  await visit("99", "/old");
  mocks.insert.mockImplementationOnce(async () => {
    await new Promise((resolve) => setTimeout(resolve, 10));
    throw new Error("write failed");
  });
  const flushing = eventBuffer.flush();
  vi.setSystemTime(new Date("2026-03-03T00:00:00Z"));
  const deleting = remove("2026-03-03");
  await vi.advanceTimersByTimeAsync(0);
  expect(mocks.remove).not.toHaveBeenCalled();
  await vi.advanceTimersByTimeAsync(10);
  await flushing;
  expect((await deleting).status).toBe(204);
  await eventBuffer.flush();
  expect(mocks.insert).toHaveBeenCalledOnce();
});

it("reuses assigned sessions on retries and rotates the visitor at UTC midnight", async () => {
  vi.useFakeTimers();
  vi.setSystemTime(new Date("2026-03-02T23:59:58Z"));
  await visit("99", "/private-path");
  mocks.insert.mockRejectedValueOnce(new Error("write failed"));
  await eventBuffer.flush();
  const [original] = mocks.insert.mock.calls[0][0];
  expect(original.sessionId).toMatch(/^[a-f0-9]{16}$/);
  expect(mocks.query.mock.calls[0][1][0]).not.toMatch(/private-path|192\.0\.2/);

  vi.setSystemTime(new Date("2026-03-02T23:59:59Z"));
  await visit("99", "/next");
  vi.setSystemTime(new Date("2026-03-03T00:00:00Z"));
  await visit("99", "/today");
  await eventBuffer.flush();
  const [retried, next, today] = mocks.insert.mock.calls[1][0];
  expect(retried.sessionId).toBe(original.sessionId);
  expect(next.visitorId).toBe(original.visitorId);
  expect(today.visitorId).not.toBe(original.visitorId);
  expect(mocks.query).toHaveBeenCalledTimes(2);
  expect(JSON.parse(mocks.query.mock.calls[1][1][0])).toHaveLength(2);
});

it("expires completed UTC days only when explicitly configured", async () => {
  vi.useFakeTimers();
  vi.setSystemTime(new Date("2026-03-03T10:15:00Z"));
  vi.stubEnv("ANALYTICS_RETENTION_DAYS", "");
  startAnalyticsExpiry();
  expect(vi.getTimerCount()).toBe(0);
  vi.stubEnv("ANALYTICS_RETENTION_DAYS", "-1");
  expect(startAnalyticsExpiry).toThrow("ANALYTICS_RETENTION_DAYS");
  vi.setSystemTime(new Date("2026-02-20"));
  await visit("99", "/old");
  await visit("42", "/old");
  vi.setSystemTime(new Date("2026-03-03T10:15:00Z"));
  vi.stubEnv("ANALYTICS_RETENTION_DAYS", "7");
  startAnalyticsExpiry();
  await vi.advanceTimersByTimeAsync(86_400_000);
  await eventBuffer.flush();
  expect(mocks.insert).not.toHaveBeenCalled();
  expect(mocks.remove.mock.calls).toEqual([
    [null, new Date("2026-02-24")],
    [null, new Date("2026-02-25")],
  ]);
});
