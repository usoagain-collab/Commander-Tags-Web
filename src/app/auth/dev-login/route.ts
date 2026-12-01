// Signs in to the test account with no Discord/Google step, for local development only. The account has no
// password: the service-role key makes a one-time sign-in token, which we swap for a session cookie right here.
import { NextResponse, type NextRequest } from "next/server";
import { adminApi } from "@/api/admin";
import { serverApi } from "@/api/server";
import { devLoginEnabled, isLocalHost, TEST_USER_EMAIL } from "@/lib/dev-login";
import { safeNext } from "@/lib/safe-next";

export async function GET(request: NextRequest) {
  const { searchParams, origin } = request.nextUrl;
  // The Host header, because nextUrl.hostname says localhost even for a request to this PC's network address.
  const hostname = (request.headers.get("host") ?? "").split(":")[0];
  if (!devLoginEnabled() || !isLocalHost(hostname)) return new NextResponse("Not found", { status: 404 });

  const admin = adminApi();
  const { error: createError } = await admin.accounts.createUser(TEST_USER_EMAIL);
  if (createError && createError.code !== "email_exists") {
    return new NextResponse(`Test sign-in failed: ${createError.message}`, { status: 500 });
  }

  const { data, error: linkError } = await admin.accounts.magicLink(TEST_USER_EMAIL);
  if (linkError) return new NextResponse(`Test sign-in failed: ${linkError.message}`, { status: 500 });

  const api = await serverApi();
  const { error } = await api.accounts.verifyMagicLink(data.properties.hashed_token);
  if (error) return new NextResponse(`Test sign-in failed: ${error.message}`, { status: 500 });

  return NextResponse.redirect(`${origin}${safeNext(searchParams.get("next"))}`);
}
