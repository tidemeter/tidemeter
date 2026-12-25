import { NextRequest } from "next/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("payload", () => ({ getPayload: vi.fn() }));
vi.mock("@payload-config", () => ({ default: {} }));
vi.mock("@/lib/ingestion/processor", () => ({ processEvent: vi.fn() }));
vi.mock("@/lib/website-cache", () => ({
  getCachedWebsite: vi.fn(() => ({ id: "1", domain: "example.com" })),
  setCachedWebsite: vi.fn(),
}));

import { POST } from "@/app/api/collect/route";
import { processEvent } from "@/lib/ingestion/processor";

function request(fields: Record<string, unknown> = {}) {
  return new NextRequest("http://localhost/api/collect", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Origin: "https://example.com",
    },
    body: JSON.stringify({ websiteId: "public-id", url: "/", ...fields }),
  });
}

describe("collect validation after the Zod upgrade", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.stubEnv("DEMO_MODE", "false");
  });
  afterEach(() => vi.unstubAllEnvs());

  it("rejects all tracking in demo mode before processing the event", async () => {
    vi.stubEnv("DEMO_MODE", "true");
    expect((await POST(request())).status).toBe(403);
    expect(processEvent).not.toHaveBeenCalled();
  });

  it.each([undefined, {}, { plan: "pro 🌊", seats: 3, active: true }])(
    "accepts optional custom data containing scalar values: %j",
    async (data) => {
      expect((await POST(request({ data }))).status).toBe(202);
      expect(processEvent).toHaveBeenCalledWith(
        expect.objectContaining({
          websiteId: "1",
          name: "pageview",
          referrer: "",
        }),
      );
      expect(vi.mocked(processEvent).mock.calls[0][0].data).toEqual(data);
    },
  );

  it.each([
    { name: "sign\0up" },
    { userId: "user\0id" },
    { data: { "bad\0key": true } },
    { data: { plan: "pro\0" } },
    { data: { plan: "\uD800" } },
  ])(
    "rejects text that would invalidate the database batch: %j",
    async (fields) => {
      expect((await POST(request(fields))).status).toBe(400);
      expect(processEvent).not.toHaveBeenCalled();
    },
  );

  it.each([
    null,
    [],
    { nested: { value: true } },
    { values: [1, 2] },
    { value: "x".repeat(1025) },
    Object.fromEntries(Array.from({ length: 33 }, (_, i) => [`key${i}`, i])),
  ])("rejects invalid or oversized custom data: %j", async (data) => {
    const response = await POST(request({ data }));
    expect(response.status).toBe(400);
    expect(await response.json()).toEqual({ error: "Invalid payload" });
    expect(processEvent).not.toHaveBeenCalled();
  });
});
