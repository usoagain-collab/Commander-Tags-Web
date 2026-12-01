// The data API for server components, route handlers and server actions, running as the signed-in visitor
// (their sign-in cookies). Pages that use it are per-visitor, so they need the middleware (src/middleware.ts).
import { makeApi, type Api } from "./index";
import { createClient } from "./supabase/server";

export async function serverApi(): Promise<Api> {
  return makeApi(await createClient());
}

export { getCurrentUser } from "./supabase/user";
export { getProfileLook } from "./supabase/profile";
export type { Theme } from "./supabase/profile";
