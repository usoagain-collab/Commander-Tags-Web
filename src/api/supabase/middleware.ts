// Refreshes the Supabase session cookie on every request, so server components always see a valid sign-in.
import { createServerClient } from "@supabase/ssr";
import { NextResponse, type NextRequest } from "next/server";

export async function updateSession(request: NextRequest) {
  let response = NextResponse.next({ request });

  const supabase = createServerClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY!,
    {
      cookies: {
        getAll() {
          return request.cookies.getAll();
        },
        setAll(cookiesToSet) {
          cookiesToSet.forEach(({ name, value }) => request.cookies.set(name, value));
          response = NextResponse.next({ request });
          cookiesToSet.forEach(({ name, value, options }) => response.cookies.set(name, value, options));
        },
      },
    },
  );

  // Don't put code between createServerClient and getClaims: it refreshes an expired session (writing the new
  // cookies), then checks the token's signature locally instead of asking the Auth server on every request.
  const { data } = await supabase.auth.getClaims();
  const user = data?.claims?.sub ?? null;

  // Signed-out visitors to My decks go to the login page, then come back. A single deck page (and its
  // playtest) may be a shared link, so those pages decide for themselves (Phase 7a).
  const path = request.nextUrl.pathname;
  const deckPage = /^\/decks\/[0-9a-f-]{36}(\/playtest|\/view|\/playtest\/view)?\/?$/i.test(path);
  // Playgroups (V3) are for signed-in players only, invite links included: the link comes back after sign-in.
  // Trades and trade pages (migration 0073) too, so a shared trade page link works after signing in.
  const signedInOnly = path.startsWith("/playgroups") || path.startsWith("/trades") || path.startsWith("/traders");
  if (!user && ((path.startsWith("/decks") && !deckPage) || signedInOnly)) {
    const url = request.nextUrl.clone();
    url.pathname = "/login";
    url.search = `?next=${encodeURIComponent(request.nextUrl.pathname + request.nextUrl.search)}`;
    return NextResponse.redirect(url);
  }

  return response;
}
