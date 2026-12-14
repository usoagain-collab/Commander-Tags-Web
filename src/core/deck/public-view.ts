// Public deck cache (Dec 4, 2026): which deck page requests may get the copy cached at Vercel's edge.
//
// Only signed-out visitors do. A signed-in visitor might be the owner or a co-builder (who must get the editor, not
// a read-only copy), and their own view settings shape the page, so they keep the per-visitor page. Anyone holding a
// Supabase sign-in cookie counts as signed in, even an expired one: guessing "signed in" only costs speed, never
// shows the wrong page.

const DECK_PAGE = /^\/decks\/([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})(\/playtest)?\/?$/i;

/** The cached view's path for a deck page, or for its playtester (Dec 5, 2026). */
export function publicViewPath(deckId: string, playtest = false): string {
  return `/decks/${deckId.toLowerCase()}${playtest ? "/playtest" : ""}/view`;
}

/** True when a cookie by this name means someone may be signed in (Supabase: sb-<ref>-auth-token, maybe split .0, .1). */
export function isSignInCookie(name: string): boolean {
  return name.startsWith("sb-") && name.includes("-auth-token");
}

/** Where to send this request instead, or null to serve the per-visitor page as before. */
export function publicViewRewrite(pathname: string, cookieNames: string[]): string | null {
  const m = DECK_PAGE.exec(pathname);
  if (!m) return null;
  if (cookieNames.some(isSignInCookie)) return null;
  return publicViewPath(m[1], !!m[2]);
}
