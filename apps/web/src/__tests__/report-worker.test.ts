import { afterEach, beforeEach, expect, it, vi } from "vitest";
import type { Payload } from "payload";
import { runReports, startReports } from "@/lib/reports/worker";
import { weeklySchedule } from "@/lib/reports/settings";

const repo = vi.hoisted(() => ({
  countGoalCompletions: vi.fn(),
  getStats: vi.fn(),
  getBreakdown: vi.fn(),
}));
vi.mock("@/lib/analytics", () => ({ getAnalyticsRepository: () => repo }));
vi.mock("@payloadcms/email-nodemailer", () => ({ nodemailerAdapter: vi.fn() }));
vi.mock("@payloadcms/email-resend", () => ({ resendAdapter: vi.fn() }));

const monday = new Date("2026-03-09T08:00:00Z");
const website = {
  id: 42,
  isActive: true,
  name: "Site",
  domain: "example.com",
  createdBy: 7,
};
const goals = [
  { type: "event", value: "signup" },
  { type: "page", value: "/done" },
];
const row = {
  id: 1,
  user: 7,
  website,
  goals,
  updatedAt: "2026-03-01T10:00:00Z",
  alertsThrough: "2026-03-09T07:50:00Z",
  weeklyAt: monday.toISOString(),
};

function fixture(subscription = row) {
  const account = { id: 7, email: "reader@example.com" };
  const query = vi.fn().mockResolvedValue({ rowCount: 1 });
  const sendEmail = vi.fn();
  const findByID = vi.fn().mockResolvedValue({ user: account, website });
  const payload = {
    find: vi.fn(({ collection }) => ({
      docs: collection === "report-subscriptions" ? [subscription] : [],
    })),
    findByID,
    sendEmail,
    db: { pool: { query } },
  } as unknown as Payload;
  return { payload, query, sendEmail, findByID };
}

beforeEach(() => {
  repo.countGoalCompletions.mockResolvedValue([2, 0]);
  repo.getStats.mockResolvedValue({ visitors: 10, pageviews: 15 });
  repo.getBreakdown.mockResolvedValue({ data: [] });
});

afterEach(() => {
  vi.resetAllMocks();
  vi.restoreAllMocks();
  vi.unstubAllEnvs();
  vi.useRealTimers();
});

it("does not start a report worker without configured mail", () => {
  vi.stubEnv("SMTP_HOST", "");
  vi.stubEnv("RESEND_API_KEY", "");
  vi.useFakeTimers();
  startReports(fixture().payload);
  expect(vi.getTimerCount()).toBe(0);
});

it("schedules Mondays at 08:00 UTC and compares complete calendar weeks", () => {
  expect(weeklySchedule(new Date(monday.getTime() - 1)).next).toEqual(monday);
  expect(weeklySchedule(monday)).toEqual({
    from: new Date("2026-03-02T00:00:00Z"),
    to: new Date("2026-03-08T23:59:59.999Z"),
    next: new Date("2026-03-16T08:00:00Z"),
  });
});

it("groups only matching goals, leaves time to flush, and sends a separate weekly report", async () => {
  const { payload, query, sendEmail } = fixture();
  await runReports(payload, monday);
  expect(repo.countGoalCompletions).toHaveBeenCalledWith(
    "42",
    {
      from: new Date(row.alertsThrough),
      to: new Date("2026-03-09T07:54:59.999Z"),
    },
    goals,
  );
  expect(query.mock.calls[0][1]).toEqual([
    new Date("2026-03-09T07:55:00Z"),
    1,
    row.alertsThrough,
    row.updatedAt,
  ]);
  expect(sendEmail).toHaveBeenCalledTimes(2);
  const [alert, weekly] = sendEmail.mock.calls.map(([message]) => message);
  expect(alert.to).toBe("reader@example.com");
  expect(alert.text).toContain("signup");
  expect(alert.text).not.toContain("/done");
  expect(weekly.text).toContain("Pageviews");
});

it("does not send if another replica claimed the interval or preferences changed", async () => {
  const { payload, query, sendEmail } = fixture();
  query.mockResolvedValue({ rowCount: 0 });
  await runReports(payload, monday);
  expect(sendEmail).not.toHaveBeenCalled();
});

it("checks current access even if the subscriber previously owned the site", async () => {
  const { payload, findByID, sendEmail } = fixture();
  findByID.mockResolvedValue({
    user: { id: 7, email: "old@example.com" },
    website: { ...website, team: 12 },
  });
  await runReports(payload, monday);
  expect(findByID).toHaveBeenCalled();
  expect(sendEmail).not.toHaveBeenCalled();
});

it("advances past empty intervals without sending, and skips inactive sites", async () => {
  repo.countGoalCompletions.mockResolvedValue([0, 0]);
  const active = fixture();
  await runReports(active.payload, monday);
  expect(active.query).toHaveBeenCalledTimes(2);
  expect(active.sendEmail).toHaveBeenCalledTimes(1);
  const inactive = fixture({
    ...row,
    website: { ...website, isActive: false },
  });
  await runReports(inactive.payload, monday);
  expect(inactive.query).toHaveBeenCalledTimes(2);
  expect(inactive.sendEmail).not.toHaveBeenCalled();
  expect(repo.countGoalCompletions).toHaveBeenCalledTimes(1);
});

it("isolates alert failures without logging private data or blocking the weekly report", async () => {
  const { payload, query, sendEmail } = fixture();
  const log = vi.spyOn(console, "error").mockImplementation(() => {});
  repo.countGoalCompletions.mockRejectedValue(new Error("sensitive values"));
  await runReports(payload, monday);
  expect(query).toHaveBeenCalledTimes(1);
  expect(sendEmail.mock.calls[0][0].text).toContain("Pageviews");
  expect(log.mock.calls.flat().join(" ")).not.toContain("sensitive");
});

it("claims before sending and continues with weekly delivery after a provider failure", async () => {
  const { payload, query, sendEmail } = fixture();
  const log = vi.spyOn(console, "error").mockImplementation(() => {});
  sendEmail.mockRejectedValueOnce(new Error("private recipient"));
  await runReports(payload, monday);
  expect(query).toHaveBeenCalledTimes(2);
  expect(query).toHaveBeenCalledBefore(sendEmail);
  expect(sendEmail).toHaveBeenCalledTimes(2);
  expect(sendEmail.mock.calls[1][0].text).toContain("Pageviews");
  expect(log.mock.calls.flat().join(" ")).not.toContain("private recipient");
});
