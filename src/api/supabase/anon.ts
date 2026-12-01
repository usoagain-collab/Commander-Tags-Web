// A signed-out Supabase client with no cookies, for public data on pages that are built once and cached for
// everyone (home, Precons, Browse, Commander pages). Reading cookies would make a page per-visitor.
import { createClient } from "@supabase/supabase-js";
import type { Database } from "@/api/database.types";

export function anonClient() {
  return createClient<Database>(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY!, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
}
