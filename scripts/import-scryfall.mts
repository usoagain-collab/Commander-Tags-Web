// Daily Scryfall import: downloads Oracle Cards, Oracle Tags and Art Tags, then loads them into Postgres.
//
// Run locally:  npm run import
// In CI:        the GitHub Actions workflow runs the same command with SUPABASE_DB_URL as a secret.
//
// How it stays safe to re-run:
//   - cards are upserted (decks reference oracle_id, so cards are never deleted);
//   - tags, tag_links, card_tags and illustration_tags are deleted and reloaded inside ONE transaction.
//     Until it commits, every reader keeps seeing the previous data; if anything fails, it rolls back.
import { createGunzip, gunzipSync } from "node:zlib";
import { pipeline } from "node:stream/promises";
import { createInterface } from "node:readline";
import { Readable } from "node:stream";
import pg from "pg";
import { from as copyFrom } from "pg-copy-streams";
import { fetchWithRetry } from "../src/core/scryfall/fetch-retry.ts";

const USER_AGENT = "DeckGenome/0.1 (daily bulk import; https://deckgenome.com)";

type BulkEntry = { type: string; download_uri?: string; jsonl_download_uri?: string; updated_at: string };
type Face = {
  image_uris?: Record<string, string>; illustration_id?: string; artist?: string; type_line?: string; oracle_text?: string; mana_cost?: string;
  name?: string; power?: string; toughness?: string; loyalty?: string; defense?: string; colors?: string[]; color_indicator?: string[];
};
type ScryfallCard = {
  oracle_id?: string; name: string; layout: string; mana_cost?: string; cmc?: number; type_line?: string;
  oracle_text?: string; color_identity?: string[]; legalities?: Record<string, string>; games?: string[];
  edhrec_rank?: number; prices?: { usd?: string | null; usd_foil?: string | null; usd_etched?: string | null }; image_uris?: Record<string, string>;
  illustration_id?: string; artist?: string; card_faces?: Face[]; game_changer?: boolean; produced_mana?: string[];
  released_at?: string; id?: string; power?: string; toughness?: string; loyalty?: string; defense?: string; colors?: string[]; color_indicator?: string[]; all_parts?: { id: string; component: string; name: string; type_line?: string }[];
};
type Tagging = { oracle_id?: string; illustration_id?: string; weight?: string; annotation?: string | null };
type ScryfallTag = {
  id: string; slug: string; label: string; type: string; description?: string | null; aliases?: string[];
  parent_ids?: string[]; child_ids?: string[]; taggings?: Tagging[];
};

// ---------- download & parse ----------

/** Scryfall sometimes answers 503 or 429 for a minute; wait and try again (about 2.5 minutes in all) before failing the run. */
const getWithRetry = (url: string, headers: Record<string, string>) =>
  fetchWithRetry(url, { headers }, { onRetry: ({ attempt, waitMs, reason }) => console.log(`  ${url} -> ${reason}; try ${attempt + 1} in ${Math.round(waitMs / 1000)}s`) });

async function scryfallJson<T>(url: string): Promise<T> {
  const res = await getWithRetry(url, { Accept: "application/json", "User-Agent": USER_AGENT });
  if (!res.ok) throw new Error(`GET ${url} -> HTTP ${res.status}`);
  return (await res.json()) as T;
}

/** Downloads a bulk file and returns its records. Handles gzip or plain, JSONL or a JSON array. */
async function downloadRecords<T>(entry: BulkEntry): Promise<T[]> {
  const url = entry.jsonl_download_uri ?? entry.download_uri;
  if (!url) throw new Error(`Bulk entry ${entry.type} has no download link`);
  const res = await getWithRetry(url, { "User-Agent": USER_AGENT });
  if (!res.ok) throw new Error(`GET ${url} -> HTTP ${res.status}`);
  let buf = Buffer.from(await res.arrayBuffer());
  if (buf[0] === 0x1f && buf[1] === 0x8b) buf = gunzipSync(buf); // gzip magic bytes
  const text = buf.toString("utf8").trimStart();
  if (text.startsWith("[")) return JSON.parse(text) as T[];
  return text.split("\n").filter((line) => line.trim()).map((line) => JSON.parse(line) as T);
}

type PrintingPrices = { usd: number | null; usd_foil: number | null; usd_etched: number | null; image_v: string | null; artist: string | null };
/** Scryfall's version stamp on an image address (the number after "?"): it changes when the picture is replaced. */
const imageVersion = (c: ScryfallCard) => (c.image_uris?.normal ?? c.card_faces?.[0]?.image_uris?.normal)?.match(/\?(\d+)/)?.[1] ?? null;

/**
 * The cheapest USD price per card across every printing. oracle_cards carries one printing, which is often a promo
 * with no regular price (Sol Ring, Command Tower). Read line by line, because default_cards is several hundred MB
 * (JSONL, usually gzipped). Foil prices count only when a card has no regular price at all. If this fails, the
 * import still runs on oracle_cards prices, and says so in its log. The same read collects today's prices of the
 * printings decks have chosen (migration 0025).
 */
async function cheapestPrices(entry: BulkEntry, inDecks: Set<string>, printingPrices: Map<string, PrintingPrices>) {
  const url = entry.jsonl_download_uri ?? entry.download_uri;
  if (!url?.includes(".jsonl")) throw new Error("default_cards has no JSONL download link");
  const res = await getWithRetry(url, { "User-Agent": USER_AGENT });
  if (!res.ok || !res.body) throw new Error(`GET ${url} -> HTTP ${res.status}`);
  const regular = new Map<string, number>();
  const foil = new Map<string, number>();
  const keepLowest = (map: Map<string, number>, id: string, price: string | null | undefined) => {
    const n = Number(price);
    if (price && n > 0 && !(map.get(id)! <= n)) map.set(id, n);
  };
  const raw = Readable.fromWeb(res.body as import("node:stream/web").ReadableStream);
  // fetch undoes Content-Encoding gzip by itself; only a file that is itself .gz still needs unpacking.
  const zipped = url.endsWith(".gz") && !res.headers.get("content-encoding");
  for await (const line of createInterface({ input: zipped ? raw.pipe(createGunzip()) : raw })) {
    if (!line.trim()) continue;
    const card = JSON.parse(line) as ScryfallCard;
    if (card.id && inDecks.has(card.id)) {
      const n = (p: string | null | undefined) => (p ? Number(p) : null);
      printingPrices.set(card.id, { usd: n(card.prices?.usd), usd_foil: n(card.prices?.usd_foil), usd_etched: n(card.prices?.usd_etched), image_v: imageVersion(card), artist: card.artist ?? card.card_faces?.[0]?.artist ?? null });
    }
    if (!card.oracle_id) continue;
    keepLowest(regular, card.oracle_id, card.prices?.usd);
    keepLowest(foil, card.oracle_id, card.prices?.usd_foil);
    keepLowest(foil, card.oracle_id, card.prices?.usd_etched);
  }
  return new Map([...foil, ...regular]);
}

// ---------- CSV encoding for COPY ----------

type Cell = string | number | boolean | null | undefined;

const pgArray = (items: string[] | undefined) =>
  `{${(items ?? []).map((s) => `"${s.replace(/\\/g, "\\\\").replace(/"/g, '\\"')}"`).join(",")}}`;

const csvCell = (v: Cell) => {
  if (v === null || v === undefined) return ""; // unquoted empty = NULL
  const s = String(v);
  return `"${s.replace(/"/g, '""')}"`;
};

const csvRow = (cells: Cell[]) => cells.map(csvCell).join(",") + "\n";

async function copyRows(client: pg.PoolClient | pg.Client, table: string, columns: string[], rows: Cell[][]) {
  if (rows.length === 0) return;
  const sql = `copy ${table} (${columns.join(", ")}) from stdin with (format csv)`;
  const stream = client.query(copyFrom(sql));
  async function* lines() {
    for (const row of rows) yield csvRow(row);
  }
  await pipeline(Readable.from(lines()), stream);
}

// ---------- transform ----------

// Only these two sizes are read anywhere (card_summaries); the rest are built from the printing id (M1, migration 0069).
const IMAGE_SIZES = ["normal", "art_crop"];

function pickImages(uris: Record<string, string> | undefined) {
  if (!uris) return null;
  return JSON.stringify(Object.fromEntries(IMAGE_SIZES.filter((k) => uris[k]).map((k) => [k, uris[k]])));
}

function joinFaces(card: ScryfallCard, key: "type_line" | "oracle_text" | "mana_cost", sep: string) {
  if (card[key] !== undefined) return card[key];
  const parts = (card.card_faces ?? []).map((f) => f[key]).filter((s): s is string => s !== undefined);
  return parts.length ? parts.join(sep) : null;
}

function cardRow(c: ScryfallCard, cheapest: Map<string, number>): Cell[] {
  const front = c.card_faces?.[0];
  const price = cheapest.get(c.oracle_id!) ?? c.prices?.usd;
  return [
    c.oracle_id,
    c.name,
    c.layout,
    joinFaces(c, "mana_cost", " // "),
    c.cmc ?? 0,
    joinFaces(c, "type_line", " // ") ?? "",
    joinFaces(c, "oracle_text", "\n//\n"),
    pgArray(c.color_identity),
    // Only Commander legality is read (commander_status, commander_legal); card details fetch the rest live.
    JSON.stringify(c.legalities?.commander ? { commander: c.legalities.commander } : {}),
    pgArray(c.games),
    c.edhrec_rank ?? null,
    price ? Number(price) : null,
    pickImages(c.image_uris ?? front?.image_uris),
    c.illustration_id ?? front?.illustration_id ?? null,
    c.game_changer ?? false,
    pgArray(c.produced_mana),
    c.released_at ?? null,
    c.artist ?? front?.artist ?? null,
  ];
}

// Printed faces for the rules engine (PR 6, migration 0068): one row per face, or one row for a single-face card.
// Split, flip and adventure cards keep their colors on the card, not the faces, so fall back to the card's.
const FACE_COLUMNS = [
  "oracle_id", "face_index", "name", "mana_cost", "type_line", "oracle_text", "power", "toughness", "loyalty", "defense", "colors", "color_indicator",
];
function faceRows(c: ScryfallCard): Cell[][] {
  const faces: Face[] = c.card_faces?.length ? c.card_faces : [c];
  return faces.map((f, i) => [
    c.oracle_id,
    i,
    f.name ?? c.name,
    f.mana_cost || null,
    f.type_line ?? c.type_line ?? "",
    f.oracle_text ?? "",
    f.power ?? null,
    f.toughness ?? null,
    f.loyalty ?? null,
    f.defense ?? null,
    pgArray(f.colors ?? c.colors ?? []),
    f.color_indicator ? pgArray(f.color_indicator) : null,
  ]);
}

const CARD_COLUMNS = [
  "oracle_id", "name", "layout", "mana_cost", "mana_value", "type_line", "oracle_text", "color_identity",
  "legalities", "games", "edhrec_rank", "price_usd", "image_uris", "default_illustration_id",
  "game_changer", "produced_mana", "released_at", "artist",
];

// Rebuilds card_pool, the precon list and the tag tree (refactor M1, migration 0069), after counts are recorded,
// because the tag tree reads them. A failure leaves yesterday's prepared data and doesn't fail the import.
async function refreshPrepared(client: pg.Client, log: (m: string) => void) {
  try {
    const r = await client.query("select public.refresh_prepared() as r");
    log(`prepared data refreshed: ${JSON.stringify(r.rows[0].r)}`);
  } catch (err) {
    log(`prepared data refresh skipped: ${err instanceof Error ? err.message : err}`);
  }
}

// ---------- main ----------

async function main() {
  const dbUrl = process.env.SUPABASE_DB_URL;
  if (!dbUrl) throw new Error("SUPABASE_DB_URL is not set");
  const t0 = Date.now();
  const log = (msg: string) => console.log(`[${((Date.now() - t0) / 1000).toFixed(1)}s] ${msg}`);

  const client = new pg.Client({ connectionString: dbUrl, ssl: { rejectUnauthorized: false } });
  await client.connect();
  const run = await client.query<{ id: string }>("insert into public.import_runs default values returning id");
  const runId = run.rows[0].id;

  try {
    // 1. Find today's files.
    const listing = await scryfallJson<{ data: BulkEntry[] }>("https://api.scryfall.com/bulk-data");
    const entry = (type: string) => {
      const e = listing.data.find((b) => b.type === type);
      if (!e) throw new Error(`Bulk type ${type} missing from Scryfall listing`);
      return e;
    };

    // 2. Download (sequentially: polite to Scryfall, and keeps memory lower).
    log("Downloading oracle_cards ...");
    const cards = (await downloadRecords<ScryfallCard>(entry("oracle_cards"))).filter((c) => c.oracle_id);
    log(`  ${cards.length} cards`);
    log("Downloading default_cards for prices ...");
    const inDecks = await client.query<{ printing_id: string }>("select printing_id from public.deck_cards where printing_id is not null union select printing_id from public.preferred_printings union select printing_id from public.collection_cards where printing_id is not null");
    const printingPrices = new Map<string, PrintingPrices>();
    const cheapest = await cheapestPrices(entry("default_cards"), new Set(inDecks.rows.map((r) => r.printing_id)), printingPrices).catch((e) => {
      log(`  Couldn't read default_cards, using oracle_cards prices: ${e}`);
      return new Map<string, number>();
    });
    log(`  ${cheapest.size} cards priced`);
    log("Downloading oracle_tags ...");
    const oracleTags = await downloadRecords<ScryfallTag>(entry("oracle_tags"));
    log(`  ${oracleTags.length} oracle tags`);
    log("Downloading art_tags ...");
    const artTags = await downloadRecords<ScryfallTag>(entry("art_tags"));
    log(`  ${artTags.length} art tags`);

    // 3. Build rows. Skip anything that would break a foreign key, and count what was skipped.
    const cardIds = new Set(cards.map((c) => c.oracle_id!));
    const allTags = [...oracleTags.map((t) => ({ t, kind: "oracle" })), ...artTags.map((t) => ({ t, kind: "art" }))];
    const tagIds = new Set(allTags.map(({ t }) => t.id));

    const tagRows: Cell[][] = [];
    const links = new Set<string>(); // "parent|child", merged from both directions
    const cardTagRows: Cell[][] = [];
    const illusTagRows: Cell[][] = [];
    const skipped = { card_tags_unknown_card: 0, links_unknown_tag: 0, duplicate_taggings: 0 };

    for (const { t, kind } of allTags) {
      tagRows.push([t.id, t.slug, t.label, kind, t.description ?? null, pgArray(t.aliases), t.taggings?.length ?? 0]);
      for (const p of t.parent_ids ?? []) {
        if (tagIds.has(p) && p !== t.id) links.add(`${p}|${t.id}`);
        else skipped.links_unknown_tag++;
      }
      for (const c of t.child_ids ?? []) {
        if (tagIds.has(c) && c !== t.id) links.add(`${t.id}|${c}`);
        else skipped.links_unknown_tag++;
      }
      const seen = new Set<string>();
      for (const g of t.taggings ?? []) {
        const key = kind === "oracle" ? g.oracle_id : g.illustration_id;
        if (!key) continue;
        if (seen.has(key)) { skipped.duplicate_taggings++; continue; }
        seen.add(key);
        if (kind === "oracle") {
          if (!cardIds.has(key)) { skipped.card_tags_unknown_card++; continue; }
          cardTagRows.push([key, t.id, g.weight ?? null, g.annotation ?? null]);
        } else {
          illusTagRows.push([key, t.id, g.weight ?? null, g.annotation ?? null]);
        }
      }
    }
    const linkRows = [...links].map((l) => l.split("|"));

    // Tokens each card makes (Phase 6c), from all_parts. Token cards list themselves too; skip that.
    const tokenRows: Cell[][] = [];
    const tokenSeen = new Set<string>();
    for (const c of cards) {
      for (const part of c.all_parts ?? []) {
        if (part.component !== "token" || part.id === c.id) continue;
        const key = `${c.oracle_id}|${part.id}`;
        if (tokenSeen.has(key)) continue;
        tokenSeen.add(key);
        tokenRows.push([c.oracle_id, part.id, part.name, part.type_line ?? ""]);
      }
    }

    // 4. Load everything in one transaction.
    log("Loading into Postgres ...");
    await client.query("begin");

    await client.query(
      `create temp table cards_stage as select ${CARD_COLUMNS.join(", ")} from public.cards with no data`,
    );
    await copyRows(client, "cards_stage", CARD_COLUMNS, cards.map((c) => cardRow(c, cheapest)));
    const updates = CARD_COLUMNS.filter((c) => c !== "oracle_id").map((c) => `${c} = excluded.${c}`).join(", ");
    await client.query(
      `insert into public.cards (${CARD_COLUMNS.join(", ")})
       select ${CARD_COLUMNS.join(", ")} from cards_stage
       on conflict (oracle_id) do update set ${updates}, updated_at = now()
       -- Only rewrite cards that actually changed: every rewrite leaves a dead row behind, which costs space.
       where (${CARD_COLUMNS.map((c) => `cards.${c}`).join(", ")})
             is distinct from (${CARD_COLUMNS.map((c) => `excluded.${c}`).join(", ")})`,
    );
    log(`  cards upserted`);

    // DELETE (not TRUNCATE) so readers aren't locked out while the new data loads.
    await client.query("delete from public.card_faces");
    await copyRows(client, "public.card_faces", FACE_COLUMNS, cards.flatMap(faceRows));
    log(`  card_faces loaded`);
    await client.query("delete from public.card_tokens");
    await client.query("delete from public.card_tags");
    await client.query("delete from public.illustration_tags");
    await client.query("delete from public.tag_links");
    await client.query("delete from public.tags");
    await copyRows(client, "public.tags", ["id", "slug", "label", "kind", "description", "aliases", "size"], tagRows);
    await copyRows(client, "public.tag_links", ["parent_id", "child_id"], linkRows);
    log(`  tags + links loaded`);
    await copyRows(client, "public.card_tags", ["oracle_id", "tag_id", "weight", "annotation"], cardTagRows);
    log(`  card_tags loaded`);
    await copyRows(client, "public.illustration_tags", ["illustration_id", "tag_id", "weight", "annotation"], illusTagRows);
    log(`  illustration_tags loaded`);
    await copyRows(client, "public.card_tokens", ["oracle_id", "token_id", "name", "type_line"], tokenRows);
    log(`  card_tokens loaded`);

    await client.query("commit");

    // Prices of chosen printings, in their own short transaction. The touch trigger stays off so a price update
    // doesn't mark every deck as just edited; disabling it locks deck_cards until commit, so this can't share the
    // long transaction above. A failure here only leaves yesterday's prices.
    if (printingPrices.size) {
      try {
        await client.query("begin");
        await client.query("alter table public.deck_cards disable trigger deck_cards_touch");
        const updated = await client.query(
          `update public.deck_cards c
           set printing_info = c.printing_info || jsonb_build_object('usd', p.usd, 'usd_foil', p.usd_foil, 'usd_etched', p.usd_etched, 'image_v', p.image_v, 'artist', p.artist)
           from jsonb_to_recordset($1::jsonb) as p(id uuid, usd numeric, usd_foil numeric, usd_etched numeric, image_v text, artist text)
           where c.printing_id = p.id
             and c.printing_info is distinct from c.printing_info || jsonb_build_object('usd', p.usd, 'usd_foil', p.usd_foil, 'usd_etched', p.usd_etched, 'image_v', p.image_v, 'artist', p.artist)`,
          [JSON.stringify([...printingPrices].map(([id, prices]) => ({ id, ...prices })))],
        );
        await client.query("alter table public.deck_cards enable trigger deck_cards_touch");
        const defaults = await client.query(
          `update public.preferred_printings c
           set printing_info = c.printing_info || jsonb_build_object('usd', p.usd, 'usd_foil', p.usd_foil, 'usd_etched', p.usd_etched, 'image_v', p.image_v, 'artist', p.artist)
           from jsonb_to_recordset($1::jsonb) as p(id uuid, usd numeric, usd_foil numeric, usd_etched numeric, image_v text, artist text)
           where c.printing_id = p.id
             and c.printing_info is distinct from c.printing_info || jsonb_build_object('usd', p.usd, 'usd_foil', p.usd_foil, 'usd_etched', p.usd_etched, 'image_v', p.image_v, 'artist', p.artist)`,
          [JSON.stringify([...printingPrices].map(([id, prices]) => ({ id, ...prices })))],
        );
        const owned = await client.query(
          `update public.collection_cards c
           set printing_info = c.printing_info || jsonb_build_object('usd', p.usd, 'usd_foil', p.usd_foil, 'usd_etched', p.usd_etched, 'image_v', p.image_v, 'artist', p.artist)
           from jsonb_to_recordset($1::jsonb) as p(id uuid, usd numeric, usd_foil numeric, usd_etched numeric, image_v text, artist text)
           where c.printing_id = p.id and c.printing_info is not null
             and c.printing_info is distinct from c.printing_info || jsonb_build_object('usd', p.usd, 'usd_foil', p.usd_foil, 'usd_etched', p.usd_etched, 'image_v', p.image_v, 'artist', p.artist)`,
          [JSON.stringify([...printingPrices].map(([id, prices]) => ({ id, ...prices })))],
        );
        await client.query("commit");
        log(`  ${updated.rowCount} chosen printings, ${defaults.rowCount} default printings and ${owned.rowCount} owned printings repriced`);
      } catch (e) {
        await client.query("rollback").catch(() => {});
        log(`  Couldn't refresh chosen printing prices: ${e}`);
      }
    }

    const counts = {
      cards: cards.length,
      oracle_tags: oracleTags.length,
      art_tags: artTags.length,
      tag_links: linkRows.length,
      card_tags: cardTagRows.length,
      // The theme score's N (docs/features/editor.md, Phase 3 plan): read by oracle_tag_tree() so it needn't scan 700k rows.
      tagged_cards: new Set(cardTagRows.map((r) => r[0])).size,
      tagged_illustrations: new Set(illusTagRows.map((r) => r[0])).size,
      illustration_tags: illusTagRows.length,
      card_tokens: tokenRows.length,
      card_faces: cards.reduce((n, c) => n + (c.card_faces?.length || 1), 0),
      skipped,
      source_updated_at: { oracle_cards: entry("oracle_cards").updated_at, oracle_tags: entry("oracle_tags").updated_at, art_tags: entry("art_tags").updated_at },
      seconds: Math.round((Date.now() - t0) / 1000),
    };
    await client.query(
      "update public.import_runs set status = 'succeeded', finished_at = now(), counts = $2 where id = $1",
      [runId, JSON.stringify(counts)],
    );
    // Every cards row was just rewritten. Until a vacuum marks the pages clean, suggestion_pool cannot answer
    // from its covering index (0043) and reads the 122 MB table instead, which times out on a cold database.
    // Autovacuum got there hours later, so do it now. A failure here doesn't fail the import.
    await client.query("vacuum (analyze) public.cards").catch((err) => log(`vacuum cards skipped: ${err instanceof Error ? err.message : err}`));
    await refreshPrepared(client, log);
    log("Done.");
    console.log(JSON.stringify(counts, null, 2));
  } catch (err) {
    await client.query("rollback").catch(() => {});
    await client
      .query("update public.import_runs set status = 'failed', finished_at = now(), error = $2 where id = $1", [
        runId,
        String(err instanceof Error ? err.message : err),
      ])
      .catch(() => {});
    throw err;
  } finally {
    await client.end();
  }
}

main().catch((err) => {
  console.error(err instanceof Error ? err.message : err);
  process.exit(1);
});
