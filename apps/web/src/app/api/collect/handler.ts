import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { getPayload } from "payload";
import config from "@payload-config";
import {
  inspectEvent,
  processEvent,
  type EventContext,
} from "@/lib/ingestion/processor";
import { matchesWebsite, type TestResult } from "@/lib/tracking";
import { isDemoMode } from "@/lib/demo";
import { databaseText, isWebsiteRowId } from "@/lib/validation";
import { getCachedWebsite, setCachedWebsite } from "@/lib/website-cache";
import { blockList, getClientIp } from "@/lib/ingestion/ip";
import { list, privacyRules } from "@/lib/ingestion/privacy";

// Valid website lookups are cached (in @/lib/website-cache) for 5 minutes to
// avoid a DB hit on every event, and invalidated by the Websites collection
// hooks when a site changes.

// Token-bucket rate limiter (per IP). Best-effort, in-memory; for multi-replica
// deployments put a real limiter (e.g. Redis) in front of this endpoint.
const RATE_LIMIT_PER_MINUTE = Number(
  process.env.COLLECT_RATE_LIMIT_PER_MINUTE ?? "120",
);
const rateBuckets = new Map<string, { tokens: number; updatedAt: number }>();

function rateLimit(key: string): boolean {
  if (!Number.isFinite(RATE_LIMIT_PER_MINUTE) || RATE_LIMIT_PER_MINUTE <= 0) {
    return true;
  }
  const now = Date.now();
  const refillPerMs = RATE_LIMIT_PER_MINUTE / 60_000;
  const bucket = rateBuckets.get(key) ?? {
    tokens: RATE_LIMIT_PER_MINUTE,
    updatedAt: now,
  };
  const elapsed = now - bucket.updatedAt;
  bucket.tokens = Math.min(
    RATE_LIMIT_PER_MINUTE,
    bucket.tokens + elapsed * refillPerMs,
  );
  bucket.updatedAt = now;
  if (bucket.tokens < 1) {
    rateBuckets.set(key, bucket);
    return false;
  }
  bucket.tokens -= 1;
  rateBuckets.set(key, bucket);
  // Opportunistic GC to keep the map bounded.
  if (rateBuckets.size > 10_000) {
    for (const [k, v] of rateBuckets) {
      if (now - v.updatedAt > 5 * 60_000) rateBuckets.delete(k);
    }
  }
  return true;
}

/**
 * Resolve the snippet's website identifier (public tracking id, or a legacy
 * numeric row id) to the canonical numeric website id and its domain. Returns
 * null when no active website matches. Analytics are always keyed by the
 * canonical numeric id so the dashboard and existing data keep working
 * regardless of which identifier the snippet embeds.
 */
async function resolveWebsite(websiteId: string) {
  const payload = await getPayload({ config });
  // Resolve by public id first so a public id always wins; only fall back to
  // the legacy numeric row id when no active website matches, so snippets
  // generated before publicId existed keep working without any ambiguity.
  const byPublicId = await payload.find({
    collection: "websites",
    where: {
      and: [
        { isActive: { equals: true } },
        { publicId: { equals: websiteId } },
      ],
    },
    limit: 1,
    depth: 0,
    showHiddenFields: true,
  });
  let doc = byPublicId.docs[0];
  if (!doc && isWebsiteRowId(websiteId)) {
    const byId = await payload.find({
      collection: "websites",
      where: {
        and: [{ isActive: { equals: true } }, { id: { equals: websiteId } }],
      },
      limit: 1,
      depth: 0,
      showHiddenFields: true,
    });
    doc = byId.docs[0];
  }
  if (!doc) return null;

  const resolved = {
    id: String(doc.id),
    domain: doc.domain.trim().toLowerCase(),
    excludedIps: blockList(list(doc.excludedIps)),
    rules: privacyRules(doc),
  };
  setCachedWebsite(websiteId, resolved);
  return resolved;
}

const MAX_CUSTOM_KEYS = 32;
const MAX_CUSTOM_VALUE_LEN = 1024;

const customDataSchema = z
  .record(
    databaseText,
    z.union([
      databaseText.max(MAX_CUSTOM_VALUE_LEN),
      z.number().finite(),
      z.boolean(),
    ]),
  )
  .refine(
    (obj) => Object.keys(obj).length <= MAX_CUSTOM_KEYS,
    `data may contain at most ${MAX_CUSTOM_KEYS} keys`,
  );

const baseSchema = z.object({
  websiteId: z
    .string()
    .min(1)
    .max(64)
    // Accepts the generated public id (URL-safe base64), legacy numeric row
    // ids, and UUIDs — all of which are within [A-Za-z0-9_-].
    .regex(/^[A-Za-z0-9_-]+$/),
  url: z.string().max(2048),
  name: databaseText.max(255).default("pageview"),
});

const collectSchema = baseSchema.extend({
  referrer: z.string().max(2048).default(""),
  title: z.string().max(512).default(""),
  screen: z.string().max(20).default(""),
  language: z.string().max(32).default(""),
  tracker: z.boolean().optional(),
  // Never treat a misrouted test as a live event.
  testId: z.never().optional(),
  test: z.never().optional(),
  data: customDataSchema.optional(),
  userId: databaseText.max(255).optional(),
});

const testSchema = baseSchema
  .extend({
    testId: z.string().regex(/^[A-Za-z0-9_-]{32}$/),
    keys: z.array(databaseText.max(255)).max(MAX_CUSTOM_KEYS),
  })
  .strict()
  .refine((event) => event.name !== "identify");

async function recordTest(
  websiteId: string,
  test: z.infer<typeof testSchema>,
  context: EventContext,
  hostname: string,
) {
  const inspected = inspectEvent(context);
  const base = { at: new Date().toISOString(), hostname };
  let result: TestResult;
  if (typeof inspected === "string") {
    result = { ...base, outcome: inspected };
  } else if (!test.name) {
    result = { ...base, outcome: "manual" };
  } else {
    const accepted = test.keys.filter((key) =>
      inspected.rules.properties.includes(key),
    );
    result = {
      ...base,
      outcome: "accepted",
      name: test.name,
      path: inspected.page.pathname,
      accepted,
      excluded: test.keys.length - accepted.length,
    };
  }

  // Prepend atomically across replicas. Drop the previous tenth result.
  const { db } = await getPayload({ config });
  const { rowCount } = await db.pool.query(
    `UPDATE analytics.tracking_tests
     SET events = jsonb_build_array($1::jsonb) || (events - 9)
     WHERE website_id = $2 AND test_id = $3 AND expires_at > now()`,
    [JSON.stringify(result), websiteId, test.testId],
  );
  return rowCount === 1;
}

function originHostname(origin: string) {
  try {
    const url = new URL(origin);
    if (
      (url.protocol === "https:" || url.protocol === "http:") &&
      !url.username &&
      !url.password &&
      url.pathname === "/" &&
      !url.search &&
      !url.hash &&
      url.hostname.length <= 253
    ) {
      return url.hostname;
    }
  } catch {
    return null;
  }
}

// Build CORS headers that echo the request's Origin instead of "*".
function corsHeaders(origin: string | null): Record<string, string> {
  return {
    "Access-Control-Allow-Origin": origin ?? "",
    "Access-Control-Allow-Methods": "POST",
    "Access-Control-Allow-Headers": "Content-Type",
    "Access-Control-Allow-Credentials": "true",
  };
}

export async function collect(request: NextRequest, mode: "live" | "test") {
  const origin = request.headers.get("origin");
  const headers = corsHeaders(origin);

  if (isDemoMode()) {
    return NextResponse.json(
      { error: "Tracking is disabled in demo mode" },
      { status: 403, headers },
    );
  }

  try {
    const ip = getClientIp(request.headers) || "127.0.0.1";

    if (!rateLimit(ip)) {
      return NextResponse.json(
        { error: "Rate limit exceeded" },
        {
          status: 429,
          headers: {
            ...headers,
            "Cache-Control": "no-store",
          },
        },
      );
    }

    let body: unknown;
    try {
      body = await request.json();
    } catch {
      return NextResponse.json(
        { error: "Invalid JSON" },
        { status: 400, headers },
      );
    }
    const payload =
      mode === "test" ? testSchema.parse(body) : collectSchema.parse(body);

    // Tests must see the latest privacy rules even if another replica saved them.
    const cached = mode === "live" ? getCachedWebsite(payload.websiteId) : null;
    const website = cached ?? (await resolveWebsite(payload.websiteId));
    if (!website) {
      return NextResponse.json(
        { error: "Invalid website" },
        { status: 403, headers },
      );
    }

    // Both endpoints require a browser origin on the registered site.
    if (!origin) {
      return NextResponse.json(
        { error: "Origin required" },
        { status: 403, headers },
      );
    }
    const originHost = originHostname(origin);
    if (!originHost) {
      return NextResponse.json(
        { error: "Invalid origin" },
        { status: 403, headers },
      );
    }
    if (!matchesWebsite(originHost, website.domain)) {
      return NextResponse.json(
        { error: "Origin mismatch" },
        { status: 403, headers },
      );
    }

    const context = {
      ip,
      userAgent: request.headers.get("user-agent") || "",
      excludedIps: website.excludedIps,
      rules: website.rules,
      url: payload.url,
      name: payload.name,
    };
    if (payload.testId !== undefined) {
      const active = await recordTest(website.id, payload, context, originHost);
      return new NextResponse(null, { status: active ? 204 : 404, headers });
    }

    // Older cached scripts may send the test landing page to the live endpoint.
    if (/[?&]tm_test=1(?:[&#]|$)/.test(payload.url)) {
      return new NextResponse(null, { status: 204, headers });
    }
    await processEvent({
      ...payload,
      ...context,
      websiteId: website.id,
      originHost,
    });

    return new NextResponse(null, {
      status: 202,
      headers: {
        ...headers,
        "Cache-Control": "no-store",
      },
    });
  } catch (error) {
    if (error instanceof z.ZodError) {
      return NextResponse.json(
        { error: "Invalid payload" },
        { status: 400, headers },
      );
    }
    console.error("[collect] Error processing event");
    return new NextResponse(null, {
      status: 500,
      headers,
    });
  }
}

export async function OPTIONS(request: NextRequest) {
  const origin = request.headers.get("origin");
  return new NextResponse(null, {
    status: 204,
    headers: corsHeaders(origin),
  });
}
