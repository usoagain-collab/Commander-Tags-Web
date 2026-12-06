import { NextResponse, type NextRequest } from "next/server";
import { updateSession } from "@/api/supabase/middleware";
import { publicViewRewrite } from "@/core/deck/public-view";

export async function middleware(request: NextRequest) {
  // Public deck cache (Dec 4, 2026): a signed-out visitor of a deck page gets the copy Vercel keeps at its edge,
  // under the same address. No session to refresh, so the sign-in check is skipped too.
  const view = publicViewRewrite(request.nextUrl.pathname, request.cookies.getAll().map((c) => c.name));
  if (view) return NextResponse.rewrite(new URL(view, request.url));
  return updateSession(request);
}

export const config = {
  // Only where the server reads who is signed in (refactor M2, Dec 1, 2026). Public pages (home, Guide, Terms,
  // Privacy, Login, Try, Precons, Browse, Commander pages) skip it, so Vercel serves them from its edge cache; the
  // browser's own Supabase client keeps the session fresh there. A new page or route that reads the user must be
  // listed here, or an expired session isn't refreshed; middleware-matcher.test.ts checks every route file.
  matcher: [
    "/decks/:path*",
    "/collection/:path*",
    "/settings/:path*",
    "/wishlist/:path*",
    "/playgroups/:path*",
    "/trades/:path*",
    "/traders/:path*",
    "/admin/:path*",
    "/checkin",
    "/try/save",
    "/auth/:path*",
    "/api/((?!tag-tree|browse|checkin/stop|og).*)",
  ],
};
