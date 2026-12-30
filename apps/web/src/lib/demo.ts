import type { Payload } from "payload";
import type { User } from "@/payload-types";

export const DEMO_EMAIL = "demo@demo.com";
export const DEMO_DOMAIN = "demo.example.com";
export const DEMO_PRIMARY_GOAL = { type: "event", value: "signup" } as const;

// Keep the read-only examples in step with the demo's rolling traffic.
export function demoChartNotes() {
  const now = Date.now();
  const daysAgo = (days: number) =>
    new Date(now - days * 86_400_000).toISOString().slice(0, 10);
  return [
    { date: daysAgo(12), text: "Launched the new pricing page" },
    { date: daysAgo(4), text: "Sent the product newsletter" },
  ];
}

export function isDemoMode() {
  return process.env.DEMO_MODE === "true";
}

export function getDemoDatabaseUrl() {
  const url = process.env.ANALYTICS_DATABASE_URL || process.env.DATABASE_URL;
  if (!url) throw new Error("DATABASE_URL is required for demo mode");
  return url;
}

export async function findDemoUser(payload: Payload) {
  const { docs } = await payload.find({
    collection: "users",
    where: { email: { equals: DEMO_EMAIL } },
    depth: 0,
    limit: 1,
  });
  const user = docs[0];
  if (user?.roles.includes("admin")) {
    throw new Error("Demo mode requires a non-admin demo user");
  }
  return user ?? null;
}

// Seeding and public reads must agree on which single site belongs to the demo.
export async function findDemoWebsite(payload: Payload, user: User) {
  const { docs } = await payload.find({
    collection: "websites",
    user,
    overrideAccess: false,
    where: {
      createdBy: { equals: user.id },
      team: { exists: false },
      domain: { equals: DEMO_DOMAIN },
      isActive: { equals: true },
    },
    limit: 1,
    depth: 0,
  });
  return docs[0] ?? null;
}
