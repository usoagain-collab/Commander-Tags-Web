// The signed-in look (theme, name, picture) kept in two small cookies, so the root layout never reads the database
// and pages like Guide, Precons or Browse can be built once and served from Vercel's edge (refactor M2, Dec 1, 2026).
// The cookies are hints for drawing the page, never for access: row-level security still checks every query.
//
// dg-theme  "light" | "dark", read before the first paint by HEAD_SCRIPT.
// dg-look   the header's name and picture (JSON), read by HeaderAvatar.
// Signed in or not comes from Supabase's own session cookie (sb-<project>-auth-token), so it is always current.
// /api/look writes both cookies from profiles; LookSync calls it once per browser tab and after a settings change.

export type Theme = "light" | "dark";
export type Look = { theme: Theme; name: string | null; avatarUrl: string | null };

export const THEME_COOKIE = "dg-theme";
export const LOOK_COOKIE = "dg-look";
/** A year: the theme should outlive a session. LookSync rechecks once per tab, so a change on another device lands. */
export const LOOK_MAX_AGE = 60 * 60 * 24 * 365;

/** Supabase's session cookie, possibly split into numbered chunks (.0, .1, ...). */
const AUTH_COOKIE = /(?:^|;\s*)sb-[^=;]+-auth-token(?:\.0)?=/;

export function hasAuthCookie(cookieHeader: string) {
  return AUTH_COOKIE.test(cookieHeader);
}

export function readTheme(value: string | null | undefined): Theme {
  return value === "light" ? "light" : "dark";
}

/** The dg-look value before cookie encoding. Next's res.cookies.set() URL-encodes it itself, so the server sets this. */
export function lookJson(look: Pick<Look, "name" | "avatarUrl">) {
  return JSON.stringify({ n: look.name ?? null, a: look.avatarUrl ?? null });
}

/** The dg-look value as it sits in document.cookie (URL-encoded once). */
export function encodeLook(look: Pick<Look, "name" | "avatarUrl">) {
  return encodeURIComponent(lookJson(look));
}

export function decodeLook(value: string | null | undefined): Pick<Look, "name" | "avatarUrl"> | null {
  if (!value) return null;
  try {
    let text = decodeURIComponent(value);
    // Cookies written Dec 1-4, 2026 were encoded twice (encodeURIComponent, then Next again), so the header showed a
    // blank circle. Undo the second layer until LookSync rewrites them.
    if (text.startsWith("%")) text = decodeURIComponent(text);
    const raw = JSON.parse(text) as { n?: unknown; a?: unknown };
    const str = (v: unknown, max: number) => (typeof v === "string" && v.length <= max ? v : null);
    // Only http(s) pictures: the value comes from a cookie, so never trust it as any other kind of address.
    const a = str(raw.a, 2000);
    return { name: str(raw.n, 80), avatarUrl: a && /^https:\/\//.test(a) ? a : null };
  } catch {
    return null;
  }
}

/** One cookie's value from a document.cookie style string. */
export function cookieValue(cookieHeader: string, name: string): string | null {
  for (const part of cookieHeader.split(";")) {
    const i = part.indexOf("=");
    if (i > 0 && part.slice(0, i).trim() === name) return part.slice(i + 1).trim();
  }
  return null;
}

/**
 * Runs in <head> before the body paints: sets data-theme from dg-theme (a light-mode user sees no dark flash) and
 * data-auth="in" while a Supabase session cookie exists. CSS then hides the header's signed-out or signed-in half
 * (.auth-in / .auth-out in globals.css), so one cached page fits everyone.
 */
export const HEAD_SCRIPT = `(function(){try{var c=document.cookie,d=document.documentElement,m=c.match(/(?:^|;\\s*)${THEME_COOKIE}=(light|dark)/);if(m)d.setAttribute("data-theme",m[1]);if(${AUTH_COOKIE.toString()}.test(c))d.setAttribute("data-auth","in")}catch(e){}})()`;
