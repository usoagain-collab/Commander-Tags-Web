// The data API signed out, with no cookies: public data for pages built once and cached for everyone (home,
// Precons, Browse, Commander pages). Reading cookies would make a page per-visitor.
import { makeApi, type Api } from "./index";
import { anonClient } from "./supabase/anon";

export function anonApi(): Api {
  return makeApi(anonClient());
}
