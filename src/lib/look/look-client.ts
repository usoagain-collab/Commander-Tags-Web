// Browser side of the look cookies (see look.ts): read them, keep them fresh from /api/look, and tell the header
// when they change.
import { cookieValue, decodeLook, LOOK_COOKIE, readTheme, type Look } from "./look";

const listeners = new Set<() => void>();
let cached: { raw: string | null; look: Pick<Look, "name" | "avatarUrl"> | null } = { raw: null, look: null };

/** The header's name and picture from dg-look (a stable object while the cookie is unchanged). */
export function readLook() {
  const raw = cookieValue(document.cookie, LOOK_COOKIE);
  if (raw !== cached.raw) cached = { raw, look: decodeLook(raw) };
  return cached.look;
}

export function subscribeLook(listener: () => void) {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

function changed() {
  listeners.forEach((l) => l());
}

export function signedInHint() {
  return document.documentElement.dataset.auth === "in";
}

/**
 * Asks /api/look for the account's look; the route writes the cookies. Applies the theme and the signed-in state at
 * once, so a stale session cookie (signed out elsewhere) flips the header back to Sign in.
 */
export async function refreshLook(): Promise<void> {
  try {
    const res = await fetch("/api/look", { cache: "no-store", credentials: "same-origin" });
    if (!res.ok) return;
    const body = (await res.json()) as { signedIn: boolean; theme?: string };
    const root = document.documentElement;
    if (body.signedIn) {
      root.dataset.auth = "in";
      root.dataset.theme = readTheme(body.theme);
    } else {
      delete root.dataset.auth;
    }
    changed();
  } catch {
    // Offline or blocked: keep what the cookies said.
  }
}

/** Clears the header's name and picture (signed out). The theme cookie stays, like any device setting. */
export function clearLook() {
  document.cookie = `${LOOK_COOKIE}=; Max-Age=0; Path=/; SameSite=Lax`;
  changed();
}
