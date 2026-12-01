// The data API with the service-role key: bypasses row-level security. Server-only (the import below fails the
// build if browser code ever reaches this file). Use only after checking who is asking.
import "server-only";
import { makeApi, type Api } from "./index";
import { createAdminClient } from "./supabase/admin";

export function adminApi(): Api {
  return makeApi(createAdminClient());
}
