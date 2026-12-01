// The signed-in account's look (theme, name, picture) for LookSync, written into the dg-theme and dg-look cookies
// (src/lib/look/look.ts). Signed out, it clears dg-look. Never cached.
import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { getCurrentUser } from "@/lib/supabase/user";
import { profileLook, setLookCookies } from "@/lib/look/look-server";

export async function GET() {
  const user = await getCurrentUser();
  const look = user ? await profileLook(await createClient(), user.id) : null;
  const res = NextResponse.json(look ? { signedIn: true, ...look } : { signedIn: false }, {
    headers: { "Cache-Control": "private, no-store" },
  });
  setLookCookies(res, look);
  return res;
}
