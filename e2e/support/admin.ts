// Database helpers for the end-to-end tests: they seed decks for the e2e account and check what the app saved.
// They use the service-role key, so they only ever run in Node (Playwright's side), never in the browser.
import { readFileSync } from "node:fs";
import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { DECK_PREFIX, SERVICE_ROLE_KEY, SUPABASE_URL, USER_FILE } from "./env";

let client: SupabaseClient | null = null;
export function admin(): SupabaseClient {
  if (!SERVICE_ROLE_KEY) throw new Error("SUPABASE_SERVICE_ROLE_KEY is not set");
  client ??= createClient(SUPABASE_URL, SERVICE_ROLE_KEY, { auth: { persistSession: false, autoRefreshToken: false } });
  return client;
}

/** The e2e account's user id, written by global setup. */
export function e2eUserId(): string {
  return readFileSync(USER_FILE, "utf8").trim();
}

type Resolved = { input: string; card: { oracle_id: string; name: string } };

/** Card names to oracle ids, through the same SQL function the import uses. Throws on any name it can't find. */
export async function oracleIds(names: string[]): Promise<Map<string, string>> {
  const { data, error } = await admin().rpc("resolve_card_names", { names });
  if (error) throw new Error(`resolve_card_names: ${error.message}`);
  const map = new Map<string, string>();
  for (const r of (data ?? []) as Resolved[]) map.set(r.input.toLowerCase(), r.card.oracle_id);
  const missing = names.filter((n) => !map.has(n.toLowerCase()));
  if (missing.length) throw new Error(`Cards not in the database: ${missing.join(", ")}`);
  return map;
}

/** A Simic deck with Omo as commander: enough cards that the "What's this deck about?" question stays away. */
export const OMO = "Omo, Queen of Vesuva";
export const SAMPLE_MAIN: [number, string][] = [
  [1, "Sol Ring"],
  [1, "Arcane Signet"],
  [1, "Simic Signet"],
  [1, "Cultivate"],
  [1, "Kodama's Reach"],
  [1, "Rampant Growth"],
  [1, "Counterspell"],
  [1, "Brainstorm"],
  [1, "Ponder"],
  [1, "Beast Within"],
  [1, "Cyclonic Rift"],
  [1, "Rhystic Study"],
  [1, "Harmonize"],
  [1, "Growth Spiral"],
  [1, "Command Tower"],
  [10, "Forest"],
  [10, "Island"],
];

export type SeedOptions = {
  name?: string;
  commander?: string | null;
  main?: [number, string][];
  maybe?: string[];
  visibility?: "private" | "unlisted" | "public";
};

/** Makes a deck for the e2e account straight in the database and returns its id. Private unless asked. */
export async function seedDeck(opts: SeedOptions = {}): Promise<string> {
  const commander = opts.commander === undefined ? OMO : opts.commander;
  const main = opts.main ?? SAMPLE_MAIN;
  const maybe = opts.maybe ?? [];
  const ids = await oracleIds([...(commander ? [commander] : []), ...main.map(([, n]) => n), ...maybe]);
  const db = admin();
  const { data, error } = await db
    .from("decks")
    .insert({ owner_id: e2eUserId(), name: `${DECK_PREFIX}${opts.name ?? "seeded deck"}`, visibility: opts.visibility ?? "private", target_bracket: 3 })
    .select("id")
    .single();
  if (error) throw new Error(`Couldn't seed a deck: ${error.message}`);
  const rows = [
    ...(commander ? [{ deck_id: data.id, oracle_id: ids.get(commander.toLowerCase()), board: "commander", quantity: 1 }] : []),
    ...main.map(([q, n]) => ({ deck_id: data.id, oracle_id: ids.get(n.toLowerCase()), board: "main", quantity: q })),
    ...maybe.map((n) => ({ deck_id: data.id, oracle_id: ids.get(n.toLowerCase()), board: "maybe", quantity: 1 })),
  ];
  if (rows.length) {
    const { error: rowError } = await db.from("deck_cards").insert(rows);
    if (rowError) throw new Error(`Couldn't seed deck cards: ${rowError.message}`);
  }
  return data.id as string;
}

export async function deleteDeck(id: string) {
  await admin().from("decks").delete().eq("id", id).eq("owner_id", e2eUserId());
}

export type SavedRow = { name: string; board: string; quantity: number };

/** What the database holds for a deck right now, by card name. */
export async function savedCards(deckId: string): Promise<SavedRow[]> {
  const { data, error } = await admin().from("deck_cards").select("board, quantity, cards(name)").eq("deck_id", deckId);
  if (error) throw new Error(`Couldn't read deck cards: ${error.message}`);
  return (data ?? []).map((r) => ({
    board: r.board as string,
    quantity: r.quantity as number,
    name: (r.cards as unknown as { name: string } | null)?.name ?? "?",
  }));
}

export async function deckRow(deckId: string) {
  const { data, error } = await admin().from("decks").select("*").eq("id", deckId).single();
  if (error) throw new Error(`Couldn't read the deck: ${error.message}`);
  return data as Record<string, unknown>;
}

/** Removes everything the e2e account owns that tests make: decks (their cards go with them), collection, wish list. */
export async function cleanUpAccount(userId: string) {
  const db = admin();
  await db.from("decks").delete().eq("owner_id", userId);
  await db.from("collection_cards").delete().eq("owner_id", userId);
  await db.from("wishlist").delete().eq("owner_id", userId);
}

/** Puts cards straight into the e2e account's collection (printing unknown, Unsorted). Returns their oracle ids. */
export async function seedCollection(names: string[]): Promise<string[]> {
  const ids = await oracleIds(names);
  const rows = names.map((n) => ({ owner_id: e2eUserId(), oracle_id: ids.get(n.toLowerCase())!, quantity: 1, finish: "nonfoil" }));
  const { error } = await admin().from("collection_cards").upsert(rows, { onConflict: "owner_id,oracle_id,printing_id,finish,location_id", ignoreDuplicates: true });
  if (error) throw new Error(`Couldn't seed the collection: ${error.message}`);
  return [...ids.values()];
}

export async function removeFromCollection(oracleIds: string[]) {
  await admin().from("collection_cards").delete().eq("owner_id", e2eUserId()).in("oracle_id", oracleIds);
}

/** The e2e account's saved view settings (profiles.tag_view). */
export async function tagView(): Promise<Record<string, unknown>> {
  const { data, error } = await admin().from("profiles").select("tag_view").eq("id", e2eUserId()).single();
  if (error) throw new Error(`Couldn't read tag_view: ${error.message}`);
  return (data.tag_view ?? {}) as Record<string, unknown>;
}

/** Forgets the panel layouts and card sizes (refactor M5b), keeping every other view setting. */
export async function resetLayouts() {
  const tv = await tagView();
  for (const k of Object.keys(tv)) if (k.startsWith("layout:") || k.startsWith("cardSize:")) delete tv[k];
  await admin().from("profiles").update({ tag_view: tv }).eq("id", e2eUserId());
}
