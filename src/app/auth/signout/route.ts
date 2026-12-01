import { NextResponse, type NextRequest } from "next/server";
import { serverApi } from "@/api/server";
import { setLookCookies } from "@/lib/look/look-server";

export async function POST(request: NextRequest) {
  const api = await serverApi();
  await api.auth.signOut();
  const res = NextResponse.redirect(`${request.nextUrl.origin}/`, { status: 303 });
  setLookCookies(res, null);
  return res;
}
