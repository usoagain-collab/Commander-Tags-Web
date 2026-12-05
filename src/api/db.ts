// The one Supabase client type the data API works with: typed from the live database (database.types.ts), so a
// renamed column or function argument fails the build instead of failing in someone's browser.
import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "./database.types";

export type Db = SupabaseClient<Database>;
export type { Database, Json } from "./database.types";
export type { RealtimeChannel } from "@supabase/supabase-js";

/** A row of a table or view, by name: `Row<"decks">`. */
export type Row<T extends keyof Database["public"]["Tables"] | keyof Database["public"]["Views"]> =
  T extends keyof Database["public"]["Tables"]
    ? Database["public"]["Tables"][T]["Row"]
    : T extends keyof Database["public"]["Views"]
      ? Database["public"]["Views"][T]["Row"]
      : never;

/** For an argument SQL accepts as null although the generated type doesn't say so (function arguments are never
 * marked nullable by the generator). */
export const sqlNull = null as unknown as undefined;
