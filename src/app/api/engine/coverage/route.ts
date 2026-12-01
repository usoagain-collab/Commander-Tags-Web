// Playtester alpha (Dec 1, 2026): how much of a deck plays automatically in the rules engine. Admins only for now.
import { NextResponse, type NextRequest } from "next/server";
import { isAdmin } from "@/lib/admin/access";
import { coverageOf } from "@/lib/engine-table/load";
import { createClient } from "@/lib/supabase/server";
import { getCurrentUser } from "@/lib/supabase/user";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export async function GET(req: NextRequest) {
  const user = await getCurrentUser();
  if (!isAdmin(user?.id)) return NextResponse.json({ error: "not found" }, { status: 404 });
  const deck = req.nextUrl.searchParams.get("deck") ?? "";
  if (!UUID.test(deck)) return NextResponse.json({ error: "bad deck id" }, { status: 400 });
  try {
    const sb = await createClient();
    const c = (await coverageOf(sb, [deck])).get(deck);
    return NextResponse.json(c, { headers: { "Cache-Control": "private, no-store" } });
  } catch (e) {
    return NextResponse.json({ error: e instanceof Error ? e.message : "failed" }, { status: 500 });
  }
}
