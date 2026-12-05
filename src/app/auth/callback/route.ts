// Discord/Google send the user back here with a one-time code, which we swap for a session cookie.
import { NextResponse, type NextRequest } from "next/server";
import { serverApi } from "@/api/server";
import { safeNext } from "@/lib/safe-next";
import { profileLook, setLookCookies } from "@/lib/look/look-server";

export async function GET(request: NextRequest) {
  const { searchParams, origin } = request.nextUrl;
  const code = searchParams.get("code");
  const next = safeNext(searchParams.get("next"));

  if (code) {
    const api = await serverApi();
    const { data, error } = await api.auth.exchangeCode(code);
    if (!error) {
      const res = NextResponse.redirect(`${origin}${next}`);
      // The header's theme, name and picture live in cookies (src/lib/look/look.ts); write them now so the first
      // page after sign-in already looks right. A failed read only leaves it to LookSync.
      if (data.user) await profileLook(api, data.user.id).then((look) => setLookCookies(res, look), () => {});
      return res;
    }
  }
  return NextResponse.redirect(`${origin}/login?error=1&next=${encodeURIComponent(next)}`);
}
