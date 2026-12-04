// The data API for client components: one shared instance on the browser's Supabase client (which keeps the
// sign-in session fresh by itself).
//
// Refactor M5a: the Supabase library is about 60 KB of JavaScript, so it loads the first time a page actually
// calls the API, not before the page can respond. browserApi() hands back the same Api at once; each call waits
// for the library (a few ms after the page loads) and then runs. Every API function is async for this reason.
import type { Api } from "./index";

let loading: Promise<Api> | null = null;

/** The real API, once the Supabase library has loaded. */
export function loadBrowserApi(): Promise<Api> {
  loading ??= Promise.all([import("./index"), import("./supabase/client")]).then(
    ([index, client]) => index.makeApi(client.createClient()),
    (e: unknown) => {
      loading = null; // a failed download (offline) is tried again on the next call
      throw e;
    },
  );
  return loading;
}

const modules = new Map<string, unknown>();

// Public deck cache (Dec 4, 2026): signed-out visitors see a copy of each deck kept at Vercel's edge. These calls
// change what that copy shows, so once one succeeds the server is asked to drop it (/api/decks/<id>/refresh). A
// burst of edits sends one request a second or so later; keepalive lets it finish if the tab closes.
const DECK_WRITES = new Set(["update", "applyChanges", "setSplit"]);
const refreshTimers = new Map<string, ReturnType<typeof setTimeout>>();

function deckWritten(fn: string, args: unknown[], result: unknown) {
  if (!DECK_WRITES.has(fn) || (result as { error?: unknown } | null)?.error) return;
  const first = args[0];
  const deckId = typeof first === "string" ? first : (first as { p_deck?: unknown } | null)?.p_deck;
  if (typeof deckId !== "string") return;
  clearTimeout(refreshTimers.get(deckId));
  refreshTimers.set(
    deckId,
    setTimeout(() => {
      refreshTimers.delete(deckId);
      fetch(`/api/decks/${deckId}/refresh`, { method: "POST", keepalive: true }).catch(() => {});
    }, 1200),
  );
}

function moduleOf(name: string) {
  let mod = modules.get(name);
  if (!mod) {
    mod = new Proxy(
      {},
      {
        get(_, fn) {
          // Not a thenable, and nothing for symbol lookups (React and dev tools probe objects this way).
          if (typeof fn !== "string" || fn === "then") return undefined;
          return (...args: unknown[]) =>
            loadBrowserApi()
              .then((api) => (api as unknown as Record<string, Record<string, (...a: unknown[]) => unknown>>)[name][fn](...args))
              .then((result) => {
                if (name === "decks") deckWritten(fn, args, result);
                return result;
              });
        },
      },
    );
    modules.set(name, mod);
  }
  return mod;
}

const shared = new Proxy({}, { get: (_, name) => (typeof name === "string" && name !== "then" ? moduleOf(name) : undefined) }) as Api;

export function browserApi(): Api {
  return shared;
}
