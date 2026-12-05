// Supabase client for code that runs in the browser (client components).
// Uses only the public URL and publishable key; row-level security decides what it can see.
import { createBrowserClient } from "@supabase/ssr";
import type { Database } from "@/api/database.types";

export function createClient() {
  return createBrowserClient<Database>(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY!,
  );
}
