import { type NextRequest } from "next/server";
import { updateSession } from "@/api/supabase/middleware";

export async function middleware(request: NextRequest) {
  const t0 = Date.now();
  const res = await updateSession(request);
  console.log("M8TIMING middleware", request.nextUrl.pathname, Date.now() - t0);
  return res;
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
    "/admin/:path*",
    "/checkin",
    "/try/save",
    "/auth/:path*",
    "/api/((?!tag-tree|browse|checkin/stop).*)",
  ],
};
