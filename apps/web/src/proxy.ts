import { NextRequest, NextResponse } from "next/server";
import { isDemoMode } from "@/lib/demo";

/** Paths that match exactly (no subpaths allowed). */
const EXACT_PUBLIC = new Set(["/login", "/t.js"]);

/** Path prefixes — only match when followed by `/` or end of string. */
const PREFIX_PUBLIC = ["/api/", "/admin/", "/share/", "/_next/"];

/** Paths that match anything starting with them (static assets). */
const STATIC_PUBLIC = ["/favicon.ico", "/icon", "/apple-icon"];

export function proxy(request: NextRequest) {
  const { pathname } = request.nextUrl;

  if (isDemoMode()) {
    if (pathname === "/admin" || pathname.startsWith("/admin/")) {
      return new NextResponse(null, { status: 404 });
    }
    // Dashboard pages and APIs check access to the sample site themselves.
    return NextResponse.next();
  }

  if (
    EXACT_PUBLIC.has(pathname) ||
    pathname === "/admin" ||
    PREFIX_PUBLIC.some((p) => pathname.startsWith(p)) ||
    STATIC_PUBLIC.some((p) => pathname.startsWith(p))
  ) {
    return NextResponse.next();
  }

  const token = request.cookies.get("payload-token");
  if (!token?.value) {
    const loginUrl = new URL("/login", request.url);
    return NextResponse.redirect(loginUrl);
  }

  return NextResponse.next();
}

export const config = {
  matcher: [
    /*
     * Match all paths except API routes, static files and Next.js internals.
     */
    "/((?!api/|_next/static|_next/image|favicon\\.ico|icon|apple-icon).*)",
  ],
};
