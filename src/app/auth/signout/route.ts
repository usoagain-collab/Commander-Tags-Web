import { NextResponse, type NextRequest } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { setLookCookies } from "@/lib/look/look-server";

export async function POST(request: NextRequest) {
  const supabase = await createClient();
  await supabase.auth.signOut();
  const res = NextResponse.redirect(`${request.nextUrl.origin}/`, { status: 303 });
  setLookCookies(res, null);
  return res;
}
