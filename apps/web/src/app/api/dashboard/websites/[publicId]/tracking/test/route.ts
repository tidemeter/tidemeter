import { randomBytes } from "node:crypto";
import { NextResponse } from "next/server";
import { getPayload } from "payload";
import config from "@payload-config";
import { requireWebsiteAccess } from "@/lib/auth";
import { validDomain, type TestResult } from "@/lib/tracking";

type Context = { params: Promise<{ publicId: string }> };
const headers = { "Cache-Control": "private, no-store" };

export async function POST(request: Request, { params }: Context) {
  const auth = await requireWebsiteAccess((await params).publicId, "owner");
  if ("error" in auth) return auth.error;
  if (
    request.headers.get("content-type")?.split(";")[0] !== "application/json" ||
    request.headers.get("sec-fetch-site") === "cross-site"
  ) {
    return new NextResponse(null, { status: 403 });
  }
  if (!auth.isActive || !validDomain(auth.domain.trim().toLowerCase())) {
    return NextResponse.json(
      { error: "Check the domain and enable collection first." },
      { status: 400, headers },
    );
  }
  const testId = randomBytes(24).toString("base64url");
  try {
    const { db } = await getPayload({ config });
    const { rows } = await db.pool.query<{ expires_at: Date }>(
      `INSERT INTO analytics.tracking_tests (website_id, user_id, test_id, expires_at)
       VALUES ($1, $2, $3, now() + interval '10 minutes')
       ON CONFLICT (website_id, user_id) DO UPDATE SET
         test_id = excluded.test_id, expires_at = excluded.expires_at, events = '[]'
       RETURNING expires_at`,
      [auth.websiteId, auth.user.id, testId],
    );
    return NextResponse.json(
      { testId, expiresAt: rows[0].expires_at },
      { headers, status: 201 },
    );
  } catch {
    return NextResponse.json(
      { error: "Could not start the test." },
      { status: 503, headers },
    );
  }
}

async function currentTest(request: Request, { params }: Context) {
  const auth = await requireWebsiteAccess((await params).publicId, "owner");
  if ("error" in auth) return auth.error;
  // A stale tab must never read or stop a newer test by the same owner.
  const testId = request.headers.get("x-tidemeter-test");
  if (
    !testId ||
    !/^[A-Za-z0-9_-]{32}$/.test(testId) ||
    request.headers.get("sec-fetch-site") === "cross-site"
  ) {
    return new NextResponse(null, { status: 400 });
  }

  try {
    const { db } = await getPayload({ config });
    const values = [auth.websiteId, auth.user.id, testId];
    if (request.method === "DELETE") {
      await db.pool.query(
        "DELETE FROM analytics.tracking_tests WHERE website_id = $1 AND user_id = $2 AND test_id = $3",
        values,
      );
      return new NextResponse(null, { status: 204, headers });
    }

    const { rows } = await db.pool.query<{ events: TestResult[] }>(
      `SELECT events FROM analytics.tracking_tests
       WHERE website_id = $1 AND user_id = $2 AND test_id = $3 AND expires_at > now()`,
      values,
    );
    if (!rows.length) return new NextResponse(null, { status: 404, headers });
    return NextResponse.json(rows[0], { headers });
  } catch {
    return NextResponse.json(
      { error: "Could not access the test." },
      { status: 503, headers },
    );
  }
}

export { currentTest as GET, currentTest as DELETE };
