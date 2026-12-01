// The data API for client components: one shared instance on the browser's Supabase client (which keeps the
// sign-in session fresh by itself).
import { makeApi, type Api } from "./index";
import { createClient } from "./supabase/client";

let shared: Api | null = null;

export function browserApi(): Api {
  shared ??= makeApi(createClient());
  return shared;
}
