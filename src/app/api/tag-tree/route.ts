// The oracle tag tree for the browser (Phase 3 plan: one cached daily file, shared by every deck).
// Public data, so it uses the publishable key with no user session. Since refactor M1 (migration 0069) the tree is
// built once a night into prepared_json, so a CDN miss costs one row read instead of building it.
// With ?v=<build time> (the deck page passes it) the answer never changes, so browsers and the CDN keep it a year;
// the next nightly build has a new version and so a new address. Without ?v it is cached for a day, as before.
import { createClient } from "@supabase/supabase-js";
import { NextResponse, type NextRequest } from "next/server";

export const dynamic = "force-dynamic"; // built per request (then CDN-cached), so builds never need the database

export async function GET(request: NextRequest) {
  const supabase = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY!, {
    auth: { persistSession: false },
  });
  const { data, error } = await supabase.rpc("oracle_tag_tree");
  if (error || !data) {
    return NextResponse.json({ error: error?.message ?? "No tag data" }, { status: 502 });
  }
  const versioned = request.nextUrl.searchParams.has("v");
  return NextResponse.json(data, {
    headers: {
      "Cache-Control": versioned
        ? "public, max-age=31536000, immutable"
        : // The daily import refreshes tags once a day: cache for a day, then serve stale while refreshing.
          "public, max-age=3600, s-maxage=86400, stale-while-revalidate=86400",
    },
  });
}
