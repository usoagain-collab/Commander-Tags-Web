// Server side of the look cookies (see look.ts): read the profile's look and write it onto a response.
import type { NextResponse } from "next/server";
import type { Api } from "@/api";
import { lookJson, LOOK_COOKIE, LOOK_MAX_AGE, readTheme, THEME_COOKIE, type Look } from "./look";

export async function profileLook(api: Api, userId: string): Promise<Look> {
  const { data } = await api.profiles.look(userId);
  return {
    theme: readTheme(data?.theme as string | null),
    name: (data?.display_name as string | null) ?? null,
    avatarUrl: (data?.avatar_url as string | null) ?? null,
  };
}

/** Writes dg-theme and dg-look, or clears dg-look when signed out (null). Readable by the page's own script. */
export function setLookCookies(res: NextResponse, look: Look | null) {
  const options = { path: "/", sameSite: "lax" as const, secure: process.env.NODE_ENV === "production", httpOnly: false };
  if (!look) {
    res.cookies.set(LOOK_COOKIE, "", { ...options, maxAge: 0 });
    return;
  }
  res.cookies.set(THEME_COOKIE, look.theme, { ...options, maxAge: LOOK_MAX_AGE });
  // Plain JSON: res.cookies.set() URL-encodes the value. Encoding it here too made it unreadable (blank header picture).
  res.cookies.set(LOOK_COOKIE, lookJson(look), { ...options, maxAge: LOOK_MAX_AGE });
}
