// Browse results as JSON for the static /browse page's filters (refactor M2, Dec 1, 2026). Public decks only, read
// signed out through the same five-minute cache as the page; Vercel's edge keeps each search for a minute.
import { NextResponse, type NextRequest } from "next/server";
import { parseBrowseQuery } from "@/lib/browse/public-decks";
import { searchPublicDecks } from "@/lib/browse/cached";

export async function GET(request: NextRequest) {
  const params: Record<string, string | string[]> = {};
  for (const key of new Set(request.nextUrl.searchParams.keys())) {
    const all = request.nextUrl.searchParams.getAll(key);
    params[key] = all.length > 1 ? all : all[0];
  }
  try {
    const result = await searchPublicDecks(parseBrowseQuery(params));
    return NextResponse.json(result, { headers: { "Cache-Control": "public, s-maxage=60, stale-while-revalidate=300" } });
  } catch (e) {
    console.error("browse api failed", e);
    return NextResponse.json({ error: "Couldn't load decks just now." }, { status: 503, headers: { "Cache-Control": "no-store" } });
  }
}
