import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { PUT } from "@/app/api/dashboard/websites/[publicId]/reports/route";
import * as reports from "@/lib/reports/settings";

const { user, payload } = vi.hoisted(() => ({
  user: vi.fn(),
  payload: { find: vi.fn() },
}));
vi.mock("@/lib/dashboard", () => ({ getDashboardUser: user }));
vi.mock("@payload-config", () => ({ default: {} }));
vi.mock("payload", () => ({ getPayload: () => payload }));
vi.mock("@payloadcms/email-nodemailer", () => ({ nodemailerAdapter: vi.fn() }));
vi.mock("@payloadcms/email-resend", () => ({ resendAdapter: vi.fn() }));

const signup = { type: "event", value: "signup" };
const subscription = {
  weekly: true,
  goals: [signup, { type: "page", value: "/welcome" }],
};
const site = { id: 42, team: 7, createdBy: 1, domain: "example.com" };

function put(settings: unknown) {
  return PUT(
    new Request(
      "https://analytics.test/api/dashboard/websites/public-site/reports",
      {
        method: "PUT",
        body: JSON.stringify(settings),
      },
    ),
    { params: Promise.resolve({ publicId: "public-site" }) },
  );
}

beforeEach(() => {
  vi.stubEnv("DEMO_MODE", "false");
  vi.stubEnv("RESEND_API_KEY", "");
  vi.stubEnv("SMTP_HOST", "smtp.example.com");
  user.mockResolvedValue({ id: 8, roles: ["user"] });
  payload.find.mockImplementation(({ collection }) => ({
    docs: collection === "websites" ? [site] : [{ role: "viewer" }],
  }));
  vi.spyOn(reports, "saveReportSettings").mockResolvedValue(undefined);
});

afterEach(() => {
  vi.restoreAllMocks();
  vi.resetAllMocks();
  vi.unstubAllEnvs();
});

it("allows a team viewer to subscribe only their own account on the resolved website", async () => {
  const response = await put(subscription);
  expect(response.status).toBe(200);
  expect(await response.json()).toEqual(subscription);
  expect(reports.saveReportSettings).toHaveBeenCalledWith(
    payload,
    8,
    42,
    subscription,
  );
});

it("accepts an unsubscribe when only Resend is configured", async () => {
  vi.stubEnv("SMTP_HOST", "");
  vi.stubEnv("RESEND_API_KEY", "test-key");
  const off = { weekly: false, goals: [] };
  expect((await put(off)).status).toBe(200);
  expect(reports.saveReportSettings).toHaveBeenCalledWith(payload, 8, 42, off);
});

it("keeps database details out of save errors and logs", async () => {
  const log = vi.spyOn(console, "error").mockImplementation(() => {});
  vi.mocked(reports.saveReportSettings).mockRejectedValueOnce(
    new Error("private goal"),
  );
  const response = await put(subscription);
  expect(response.status).toBe(500);
  expect(await response.json()).toEqual({
    error: "Could not save your report preferences.",
  });
  expect(log.mock.calls.flat().join(" ")).not.toContain("private goal");
});

it("rejects recipient overrides, duplicate goals, invalid definitions and excess goals", async () => {
  for (const overrides of [
    { email: "other@example.com" },
    { user: 1 },
    { website: 99 },
    { goals: [signup, signup] },
    { goals: [{ type: "event", value: "identify" }] },
    { goals: [{ type: "page", value: "/welcome?private=1" }] },
    {
      goals: Array.from({ length: 6 }, (_, i) => ({
        type: "event",
        value: "event" + i,
      })),
    },
  ]) {
    expect((await put({ ...subscription, ...overrides })).status).toBe(400);
  }
  expect(reports.saveReportSettings).not.toHaveBeenCalled();
});

it("requires a signed-in user with current website access", async () => {
  user.mockResolvedValueOnce(null);
  expect((await put(subscription)).status).toBe(401);
  payload.find
    .mockResolvedValueOnce({ docs: [site] })
    .mockResolvedValueOnce({ docs: [] });
  expect((await put(subscription)).status).toBe(403);
  expect(reports.saveReportSettings).not.toHaveBeenCalled();
});

it("disables subscriptions without an email provider and in the public demo", async () => {
  vi.stubEnv("SMTP_HOST", "  ");
  expect((await put(subscription)).status).toBe(503);
  vi.stubEnv("SMTP_HOST", "smtp.example.com");
  vi.stubEnv("DEMO_MODE", "true");
  expect((await put(subscription)).status).toBe(403);
  expect(reports.saveReportSettings).not.toHaveBeenCalled();
});
