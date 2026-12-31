/**
 * Server-side demo data seeder.
 *
 * Called from payload onInit when DEMO_MODE=true.
 * Uses Payload Local API (no HTTP needed) to create the demo user,
 * website, and funnels, then inserts sample analytics directly via SQL.
 */
import { randomBytes } from "node:crypto";
import { UAParser } from "ua-parser-js";
import type { Payload } from "payload";
import {
  backfillDemoSignupPlans,
  hasAnalyticsData,
  seedAnalyticsData,
} from "@tidemeter/analytics";
import { generatePublicId } from "@/payload/collections/websites";
import type { SavedSegment } from "./segments";
import {
  DEMO_DOMAIN,
  DEMO_EMAIL,
  DEMO_PRIMARY_GOAL,
  demoChartNotes,
  findDemoUser,
  findDemoWebsite,
  getDemoDatabaseUrl,
} from "./demo";

const EVENT_COUNT = 1500;
const DAYS_BACK = 90;

// ---------------------------------------------------------------------------
// Sample traffic
// ---------------------------------------------------------------------------

const PAGES = [
  { path: "/", title: "Home — Acme Inc" },
  { path: "/about", title: "About Us — Acme Inc" },
  { path: "/pricing", title: "Pricing — Acme Inc" },
  { path: "/blog", title: "Blog — Acme Inc" },
  { path: "/blog/getting-started", title: "Getting Started Guide — Acme Blog" },
  { path: "/blog/best-practices", title: "Best Practices — Acme Blog" },
  { path: "/blog/release-notes", title: "What's New in v2.0 — Acme Blog" },
  { path: "/docs", title: "Documentation — Acme Inc" },
  { path: "/docs/api", title: "API Reference — Acme Docs" },
  { path: "/contact", title: "Contact Us — Acme Inc" },
  { path: "/signup", title: "Sign Up — Acme Inc" },
  { path: "/login", title: "Login — Acme Inc" },
  { path: "/features", title: "Features — Acme Inc" },
];

const REFERRERS = [
  "",
  "",
  "",
  "",
  "",
  "www.google.com",
  "www.google.com",
  "www.google.com",
  "twitter.com",
  "t.co",
  "chatgpt.com",
  "github.com",
  "news.ycombinator.com",
  "www.reddit.com",
  "dev.to",
  "www.linkedin.com",
  "duckduckgo.com",
];

const USER_AGENTS = [
  "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36",
  "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36",
  "Mozilla/5.0 (Windows NT 10.0; Win64; x64; rv:133.0) Gecko/20100101 Firefox/133.0",
  "Mozilla/5.0 (Macintosh; Intel Mac OS X 10.15; rv:133.0) Gecko/20100101 Firefox/133.0",
  "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.2 Safari/605.1.15",
  "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36 Edg/131.0.0.0",
  "Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Mobile Safari/537.36",
  "Mozilla/5.0 (iPhone; CPU iPhone OS 18_2 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.2 Mobile/15E148 Safari/604.1",
  "Mozilla/5.0 (iPad; CPU OS 18_2 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.2 Mobile/15E148 Safari/604.1",
  "Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36",
];

const SCREENS: Record<string, string[]> = {
  desktop: [
    "1920x1080",
    "1920x1080",
    "2560x1440",
    "1440x900",
    "1366x768",
    "3840x2160",
    "1024x768",
  ],
  tablet: ["820x1180"],
  mobile: ["390x844", "412x915", "393x873"],
};

const NEWSLETTER = {
  source: "newsletter",
  medium: "email",
  campaign: "weekly-digest",
  content: "header",
  term: "tutorial",
};

const UTM_CAMPAIGNS = [
  {
    source: "twitter",
    medium: "social",
    campaign: "launch",
    content: "video",
    term: "features",
  },
  {
    source: "google",
    medium: "cpc",
    campaign: "brand",
    content: "search-ad",
    term: "acme",
  },
  NEWSLETTER,
  {
    source: "producthunt",
    medium: "referral",
    campaign: "launch-day",
    content: "badge",
    term: "release",
  },
];

const SIGNUP_PLANS = ["pro", "free", "team"];

const GEO_LOCATIONS = [
  { country: "US", region: "California", city: "San Francisco" },
  { country: "US", region: "California", city: "Los Angeles" },
  { country: "US", region: "New York", city: "New York" },
  { country: "US", region: "Texas", city: "Austin" },
  { country: "US", region: "Washington", city: "Seattle" },
  { country: "GB", region: "England", city: "London" },
  { country: "DE", region: "Berlin", city: "Berlin" },
  { country: "DE", region: "Bavaria", city: "Munich" },
  { country: "FR", region: "Île-de-France", city: "Paris" },
  { country: "NL", region: "North Holland", city: "Amsterdam" },
  { country: "JP", region: "Tokyo", city: "Tokyo" },
  { country: "BR", region: "São Paulo", city: "São Paulo" },
  { country: "CA", region: "Ontario", city: "Toronto" },
  { country: "AU", region: "New South Wales", city: "Sydney" },
  { country: "IN", region: "Karnataka", city: "Bangalore" },
];

const IDENTIFIED_USERS = [
  { userId: "user-alice-001" },
  { userId: "user-bob-002" },
  { userId: "user-carol-003" },
  { userId: "user-dave-004" },
  { userId: "user-eve-005" },
  { userId: "user-frank-006" },
  { userId: "user-grace-007" },
  { userId: "user-henry-008" },
];

const JOURNEY_TEMPLATES = [
  {
    weight: 30,
    steps: [
      { path: "/", title: "Home — Acme Inc" },
      { path: "/pricing", title: "Pricing — Acme Inc" },
      { path: "/signup", title: "Sign Up — Acme Inc" },
      { path: "/signup", title: "Sign Up — Acme Inc", eventName: "signup" },
      { path: "/welcome", title: "Welcome — Acme Inc" },
    ],
    dropoffRates: [0.0, 0.35, 0.4, 0.3, 0.0],
  },
  {
    weight: 20,
    steps: [
      { path: "/", title: "Home — Acme Inc" },
      { path: "/blog", title: "Blog — Acme Inc" },
      { path: "/features", title: "Features — Acme Inc" },
      { path: "/pricing", title: "Pricing — Acme Inc" },
      { path: "/signup", title: "Sign Up — Acme Inc" },
    ],
    dropoffRates: [0.0, 0.3, 0.35, 0.4, 0.35],
  },
  {
    weight: 15,
    steps: [
      { path: "/", title: "Home — Acme Inc" },
      { path: "/docs", title: "Documentation — Acme Inc" },
      { path: "/docs/api", title: "API Reference — Acme Docs" },
      { path: "/contact", title: "Contact Us — Acme Inc" },
    ],
    dropoffRates: [0.0, 0.25, 0.45, 0.3],
  },
  {
    weight: 15,
    steps: [
      { path: "/", title: "Home — Acme Inc" },
      { path: "/features", title: "Features — Acme Inc" },
      { path: "/pricing", title: "Pricing — Acme Inc" },
      {
        path: "/pricing",
        title: "Pricing — Acme Inc",
        eventName: "add_to_cart",
      },
      { path: "/pricing", title: "Pricing — Acme Inc", eventName: "checkout" },
    ],
    dropoffRates: [0.0, 0.3, 0.35, 0.45, 0.4],
  },
  { weight: 20, steps: null, dropoffRates: null },
];

const DEMO_FUNNELS = [
  {
    name: "Signup Flow",
    steps: [
      {
        name: "Homepage",
        matchType: "url_path",
        matchOperator: "equals",
        matchValue: "/",
      },
      {
        name: "Pricing Page",
        matchType: "url_path",
        matchOperator: "equals",
        matchValue: "/pricing",
      },
      {
        name: "Signup Page",
        matchType: "url_path",
        matchOperator: "equals",
        matchValue: "/signup",
      },
      {
        name: "Signed Up",
        matchType: "event_name",
        matchOperator: "equals",
        matchValue: "signup",
      },
    ],
  },
  {
    name: "Blog → Signup",
    steps: [
      {
        name: "Homepage",
        matchType: "url_path",
        matchOperator: "equals",
        matchValue: "/",
      },
      {
        name: "Blog",
        matchType: "url_path",
        matchOperator: "equals",
        matchValue: "/blog",
      },
      {
        name: "Features",
        matchType: "url_path",
        matchOperator: "equals",
        matchValue: "/features",
      },
      {
        name: "Pricing",
        matchType: "url_path",
        matchOperator: "equals",
        matchValue: "/pricing",
      },
      {
        name: "Signup",
        matchType: "url_path",
        matchOperator: "equals",
        matchValue: "/signup",
      },
    ],
  },
  {
    name: "Purchase Flow",
    steps: [
      {
        name: "Homepage",
        matchType: "url_path",
        matchOperator: "equals",
        matchValue: "/",
      },
      {
        name: "Features",
        matchType: "url_path",
        matchOperator: "equals",
        matchValue: "/features",
      },
      {
        name: "Pricing",
        matchType: "url_path",
        matchOperator: "equals",
        matchValue: "/pricing",
      },
      {
        name: "Add to Cart",
        matchType: "event_name",
        matchOperator: "equals",
        matchValue: "add_to_cart",
      },
      {
        name: "Checkout",
        matchType: "event_name",
        matchOperator: "equals",
        matchValue: "checkout",
      },
    ],
  },
] as const;

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

function pick<T>(arr: readonly T[]): T {
  return arr[Math.floor(Math.random() * arr.length)];
}

function sampleDevice(index: number) {
  const agent = USER_AGENTS[index] ?? pick(USER_AGENTS);
  const { browser, os, device } = new UAParser(agent).getResult();
  const type = device.type || "desktop";
  return {
    browser: browser.name ?? "",
    browserVersion: browser.version ?? "",
    os: os.name ?? "",
    osVersion: os.version ?? "",
    device_type: type,
    screen_size: pick(SCREENS[type] ?? SCREENS.desktop),
  };
}

function pickJourney() {
  const totalWeight = JOURNEY_TEMPLATES.reduce((s, t) => s + t.weight, 0);
  let r = Math.random() * totalWeight;
  for (const t of JOURNEY_TEMPLATES) {
    r -= t.weight;
    if (r <= 0) return t;
  }
  return JOURNEY_TEMPLATES[JOURNEY_TEMPLATES.length - 1];
}

function randomSteps(isIdentified: boolean) {
  const count = isIdentified
    ? 2 + Math.floor(Math.random() * 6)
    : Math.random() < 0.4
      ? 1
      : 1 + Math.floor(Math.random() * 5);
  return Array.from({ length: count }, (_, index) => ({
    ...pick(index === 0 ? PAGES.slice(0, 5) : PAGES),
    eventName:
      isIdentified && index > 0 && Math.random() < 0.2
        ? pick(["signup", "download", "add_to_cart", "checkout"])
        : "pageview",
  }));
}

export async function seedDemoData(payload: Payload): Promise<void> {
  const dbUrl = getDemoDatabaseUrl();

  console.log("[seed-demo] Starting demo data seed...");

  const demoUser =
    (await findDemoUser(payload)) ??
    (await payload.create({
      collection: "users",
      data: {
        email: DEMO_EMAIL,
        displayName: "Demo User",
        roles: ["user"],
      },
    }));

  const primaryGoal = DEMO_PRIMARY_GOAL;
  const chartNotes = demoChartNotes();
  const savedSegments: SavedSegment[] = [
    {
      name: "Mobile email visits to pricing",
      filters: [
        { property: "device_type", operator: "eq", value: "mobile" },
        { property: "channel", operator: "eq", value: "Email" },
        { property: "url_path", operator: "eq", value: "/pricing" },
      ],
    },
  ];
  const website =
    (await findDemoWebsite(payload, demoUser)) ??
    (await payload.create({
      collection: "websites",
      data: {
        name: "Demo Website",
        domain: DEMO_DOMAIN,
        timezone: "America/New_York",
        createdBy: demoUser.id,
        publicId: generatePublicId(),
        isActive: true,
        primaryGoal,
        savedSegments,
        chartNotes,
      },
    }));

  const websiteId = website.id;
  // Upgrade existing demo sites even when their sample traffic is already present.
  if (!website.primaryGoal || !website.savedSegments || !website.chartNotes) {
    await payload.update({
      collection: "websites",
      id: websiteId,
      data: {
        primaryGoal: website.primaryGoal ?? primaryGoal,
        savedSegments: website.savedSegments ?? savedSegments,
        chartNotes: website.chartNotes ?? chartNotes,
      },
    });
  }

  await seedFunnels(payload, websiteId, demoUser.id);

  // Insert sample analytics directly via SQL.
  const existing = await hasAnalyticsData(dbUrl, String(websiteId));
  if (existing) {
    await backfillDemoSignupPlans(dbUrl, String(websiteId));
    return;
  }

  console.log(
    `[seed-demo] Generating ${EVENT_COUNT} events over ${DAYS_BACK} days...`,
  );

  const traffic = generateSampleTraffic(String(websiteId));
  const result = await seedAnalyticsData(dbUrl, traffic);

  console.log(
    `[seed-demo] Inserted ${result.events} events, ${result.sessions} sessions, ${result.identityLinks} identity links`,
  );

  console.log("[seed-demo] Demo data seed complete");
}

export function generateSampleTraffic(websiteId: string) {
  const events = [];
  const sessions = [];
  const identityLinks = [];
  const hour = 60 * 60 * 1000;
  // Leave time for the last session to finish.
  const latestStart = Date.now() - 15 * 60_000;

  for (let i = 0; events.length < EVENT_COUNT; i++) {
    const { browserVersion, osVersion, ...device } = sampleDevice(i);
    const dailyIds = new Map<string, string>();
    const location = {
      ...(GEO_LOCATIONS[i] ?? pick(GEO_LOCATIONS)),
      ...device,
    };
    const user = IDENTIFIED_USERS[i];
    const sessionCount = user
      ? 3 + Math.floor(Math.random() * 6)
      : Math.random() < 0.35
        ? 2 + Math.floor(Math.random() * 5)
        : 1;

    for (let s = 0; s < sessionCount && events.length < EVENT_COUNT; s++) {
      // One recent, complete journey per location guarantees populated reports.
      const example = i < GEO_LOCATIONS.length && s === 0;
      // The first account returns daily, including Day 1 of its cohort.
      let hoursAgo = 1 + Math.random() * (DAYS_BACK * 24 - 1);
      if (example) hoursAgo = i;
      if (i === 0) hoursAgo = s * 24;
      const start = new Date(latestStart - hoursAgo * hour);
      // Keep each short sample journey within one UTC day.
      if (start.getUTCHours() === 23 && start.getUTCMinutes() >= 45) {
        start.setUTCMinutes(44);
      }
      const day = start.toISOString().slice(0, 10);
      let visitorId = dailyIds.get(day);
      if (!visitorId) {
        visitorId = randomBytes(8).toString("hex");
        dailyIds.set(day, visitorId);
        if (user) {
          identityLinks.push({
            website_id: websiteId,
            visitor_id: visitorId,
            user_id: user.userId,
            linked_at: start,
          });
        }
      }
      const visitor = {
        ...location,
        website_id: websiteId,
        visitor_id: visitorId,
      };
      // Include a completed signup and a drop-off for the saved mobile segment.
      const mobileEmail = example && visitor.device_type === "mobile";
      const journey = example
        ? JOURNEY_TEMPLATES[mobileEmail ? i % 2 : i % JOURNEY_TEMPLATES.length]
        : pickJourney();
      const steps = journey.steps ?? randomSteps(Boolean(user));
      const stepCount = Math.min(steps.length, EVENT_COUNT - events.length);
      const referrer = example
        ? REFERRERS[i % REFERRERS.length]
        : pick(REFERRERS);
      const utm = mobileEmail
        ? NEWSLETTER
        : example
          ? UTM_CAMPAIGNS[i]
          : Math.random() < 0.35
            ? pick(UTM_CAMPAIGNS)
            : null;
      const stepDuration = 15000 + Math.random() * 90000;
      const sessionId = randomBytes(8).toString("hex");
      const sessionEvents = [];
      for (let p = 0; p < stepCount; p++) {
        const step = steps[p];
        sessionEvents.push({
          ...visitor,
          browser_version: browserVersion,
          os_version: osVersion,
          session_id: sessionId,
          timestamp: new Date(start.getTime() + p * stepDuration),
          event_name: step.eventName ?? "pageview",
          custom_data:
            step.eventName === "signup"
              ? { plan: SIGNUP_PLANS[i % SIGNUP_PLANS.length] }
              : null,
          url_path: step.path,
          page_title: step.title,
          hostname: DEMO_DOMAIN,
          tracker: true,
          excluded_properties: step.eventName === "signup" ? 1 : 0,
          referrer_domain: p === 0 ? referrer : "",
          utm_source: p === 0 ? (utm?.source ?? "") : "",
          utm_medium: p === 0 ? (utm?.medium ?? "") : "",
          utm_campaign: p === 0 ? (utm?.campaign ?? "") : "",
          utm_content: p === 0 ? (utm?.content ?? "") : "",
          utm_term: p === 0 ? (utm?.term ?? "") : "",
        });
        if (
          !example &&
          journey.dropoffRates &&
          Math.random() < journey.dropoffRates[p]
        ) {
          break;
        }
      }
      events.push(...sessionEvents);

      const first = sessionEvents[0];
      const last = sessionEvents[sessionEvents.length - 1];
      const pageviews = sessionEvents.filter(
        (e) => e.event_name === "pageview",
      ).length;
      sessions.push({
        ...visitor,
        id: sessionId,
        started_at: start,
        ended_at: last.timestamp,
        duration: Math.floor(
          (last.timestamp.getTime() - start.getTime()) / 1000,
        ),
        entry_page: first.url_path,
        exit_page: last.url_path,
        pageviews,
        events: sessionEvents.length - pageviews,
        is_bounce: sessionEvents.length === 1,
        referrer_domain: referrer,
        utm_source: first.utm_source,
        utm_medium: first.utm_medium,
        utm_campaign: first.utm_campaign,
      });
    }
  }

  return { websiteId, events, sessions, identityLinks };
}

async function seedFunnels(
  payload: Payload,
  websiteId: number,
  demoUserId: number,
): Promise<void> {
  const existingFunnels = await payload.find({
    collection: "funnels",
    where: { website: { equals: websiteId } },
    limit: 50,
    overrideAccess: true,
  });

  for (const funnel of DEMO_FUNNELS) {
    if (existingFunnels.docs.some((doc) => doc.name === funnel.name)) continue;
    await payload.create({
      collection: "funnels",
      data: {
        name: funnel.name,
        website: websiteId,
        steps: [...funnel.steps],
        createdBy: demoUserId,
      },
    });
  }
}
