// perf:check (refactor milestone M0): records the speed numbers the refactor plan promises to improve, so every
// later milestone can be compared with the same measurements.
//
//   npm run perf:check                          pages on deckgenome.com, database, code; prints a table
//   npm run perf:check -- --label after-m1      names the saved file perf/<date>-after-m1.json
//   npm run perf:check -- --base http://localhost:3000 --tries 6
//   npm run perf:check -- --bundle             also JavaScript sizes per page (run `npm run build` first)
//   npm run perf:check -- --no-pages --no-db   skip parts
//
// What each number means:
// - pages: time until the whole HTML arrived (ms, best / median / worst of N tries, no cache) and its size. From
//   wherever this runs, so compare runs made from the same place (the Nov 30, 2026 baseline is from David's laptop
//   in Hawaii, about 110 ms from Virginia).
// - db: Supabase's own log of every call since its stats were last reset (pg_stat_statements): calls, average and
//   worst ms for the functions the plan tracks. Needs SUPABASE_DB_URL. Averages move slowly, so for a before / after
//   compare, note the date the stats were reset (printed) or reset them on purpose.
// - bundle: gzipped JavaScript a page needs before it can respond, from .next/ (production build).
// - code: lines of TypeScript per layer, Supabase calls in screen files, screen files over 500 and 700 lines.
import { gzipSync } from "node:zlib";
import { existsSync, mkdirSync, readdirSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { join } from "node:path";

const args = process.argv.slice(2);
const flag = (name: string) => args.includes(`--${name}`);
const option = (name: string, fallback: string) => {
  const i = args.indexOf(`--${name}`);
  return i >= 0 && args[i + 1] ? args[i + 1] : fallback;
};

const BASE = option("base", "https://deckgenome.com").replace(/\/$/, "");
const TRIES = Number(option("tries", "4"));
const LABEL = option("label", "");
const SUPABASE_URL = process.env.NEXT_PUBLIC_SUPABASE_URL || "https://edsjqsnsobmryltrwsca.supabase.co";
const PUBLISHABLE = process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY || "sb_publishable_RgemcrS7nZCOEuQUogHICQ_EeG2Fc8c";

type Timing = { best: number; median: number; worst: number; bytes: number; status: number };
type PageResult = { name: string; path: string } & Timing;
type DbResult = { name: string; calls: number; avgMs: number; worstMs: number };

const round = (n: number) => Math.round(n);
const median = (xs: number[]) => {
  const s = [...xs].sort((a, b) => a - b);
  return s.length % 2 ? s[(s.length - 1) / 2] : (s[s.length / 2 - 1] + s[s.length / 2]) / 2;
};

async function timeUrl(url: string): Promise<Timing> {
  const times: number[] = [];
  let bytes = 0;
  let status = 0;
  for (let i = 0; i < TRIES; i++) {
    const start = performance.now();
    const res = await fetch(url, { headers: { "cache-control": "no-cache", "user-agent": "deck-genome-perf-check" }, redirect: "manual" });
    const body = await res.arrayBuffer();
    times.push(performance.now() - start);
    bytes = body.byteLength;
    status = res.status;
  }
  return { best: round(Math.min(...times)), median: round(median(times)), worst: round(Math.max(...times)), bytes, status };
}

/** A public precon deck, so the deck page and playtester can be timed without signing in. */
async function sampleDeckId(): Promise<string | null> {
  const fromEnv = process.env.PERF_DECK_ID;
  if (fromEnv) return fromEnv;
  const res = await fetch(`${SUPABASE_URL}/rest/v1/decks?select=id&visibility=eq.public&precon=not.is.null&order=created_at.asc&limit=1`, {
    headers: { apikey: PUBLISHABLE, authorization: `Bearer ${PUBLISHABLE}` },
  });
  if (!res.ok) return null;
  const rows = (await res.json()) as { id: string }[];
  return rows[0]?.id ?? null;
}

async function pages(): Promise<PageResult[]> {
  const deck = await sampleDeckId();
  const list: [string, string][] = [
    ["Home", "/"],
    ["Guide", "/guide"],
    ["Terms", "/terms"],
    ["Login", "/login"],
    ["Try", "/try"],
    ["Precons", "/precons"],
    ["Browse", "/browse"],
    ["Tag tree (API)", "/api/tag-tree"],
    ...(deck ? ([["Deck page (precon)", `/decks/${deck}`], ["Playtest (precon)", `/decks/${deck}/playtest`]] as [string, string][]) : []),
  ];
  const out: PageResult[] = [];
  for (const [name, path] of list) {
    process.stdout.write(`  ${name}…`);
    out.push({ name, path, ...(await timeUrl(BASE + path)) });
    process.stdout.write(" done\n");
  }
  return out;
}

const DB_FUNCTIONS: [string, string][] = [
  ["suggestion_pool (Suggest)", "suggestion_pool"],
  ["precon_list", "precon_list"],
  ["wording_pool", "wording_pool"],
  ["cards_with_wording", "cards_with_wording"],
  ["oracle_tag_tree", "oracle_tag_tree"],
  ["deck_bundle (deck open)", "deck_bundle"],
  ["search_cards (quick add)", "search_cards"],
  ["apply_deck_changes (edit)", "apply_deck_changes"],
  ["card_tags_for", "card_tags_for"],
];

async function database(): Promise<{ since: string | null; functions: DbResult[] } | null> {
  const url = process.env.SUPABASE_DB_URL;
  if (!url) {
    console.log("  SUPABASE_DB_URL not set: skipping database numbers.");
    return null;
  }
  const { default: pg } = await import("pg");
  const client = new pg.Client({ connectionString: url, ssl: { rejectUnauthorized: false } });
  await client.connect();
  try {
    let since: string | null = null;
    try {
      const r = await client.query("select stats_reset from pg_stat_statements_info");
      since = r.rows[0]?.stats_reset ? new Date(r.rows[0].stats_reset).toISOString() : null;
    } catch {
      // older pg_stat_statements has no info view
    }
    const functions: DbResult[] = [];
    for (const [name, fn] of DB_FUNCTIONS) {
      // Calls through PostgREST look like: select ... from "public"."<fn>"(...) or public.<fn>(...).
      const r = await client.query(
        `select coalesce(sum(calls), 0)::bigint as calls,
                coalesce(sum(total_exec_time) / nullif(sum(calls), 0), 0) as avg,
                coalesce(max(max_exec_time), 0) as worst
           from pg_stat_statements
          where query ~* $1 and query !~* 'pg_stat_statements'`,
        [`(public"?\\.)?"?${fn}"?\\s*\\(`],
      );
      const row = r.rows[0];
      functions.push({ name, calls: Number(row.calls), avgMs: round(Number(row.avg)), worstMs: round(Number(row.worst)) });
    }
    return { since, functions };
  } finally {
    await client.end();
  }
}

type BundleResult = { route: string; gzipKb: number };

function bundles(): BundleResult[] | null {
  const manifestPath = ".next/app-build-manifest.json";
  if (!existsSync(manifestPath)) {
    console.log("  No .next/app-build-manifest.json: run `npm run build` first.");
    return null;
  }
  const manifest = JSON.parse(readFileSync(manifestPath, "utf8")) as { pages: Record<string, string[]> };
  const build = existsSync(".next/build-manifest.json")
    ? (JSON.parse(readFileSync(".next/build-manifest.json", "utf8")) as { rootMainFiles?: string[]; polyfillFiles?: string[] })
    : {};
  const shared = new Set([...(build.rootMainFiles ?? [])]);
  const sizeCache = new Map<string, number>();
  const gz = (file: string) => {
    if (!sizeCache.has(file)) {
      const p = join(".next", file);
      sizeCache.set(file, existsSync(p) ? gzipSync(readFileSync(p)).byteLength : 0);
    }
    return sizeCache.get(file)!;
  };
  const wanted = ["/page", "/decks/page", "/decks/[id]/page", "/decks/[id]/playtest/page", "/collection/page", "/precons/page", "/guide/page", "/try/page"];
  const out: BundleResult[] = [];
  for (const route of wanted) {
    const files = manifest.pages[route];
    if (!files) continue;
    const all = new Set([...shared, ...files, ...(manifest.pages["/layout"] ?? [])].filter((f) => f.endsWith(".js")));
    const bytes = [...all].reduce((n, f) => n + gz(f), 0);
    out.push({ route: route.replace(/\/page$/, "") || "/", gzipKb: Math.round(bytes / 1024) });
  }
  return out;
}

type CodeResult = {
  lines: { screens: number; logic: number; engine: number };
  supabaseCallsInScreens: number;
  screenFilesWithCalls: number;
  screenFilesOver500: number;
  screenFilesOver700: string[];
  biggestScreenFile: { file: string; lines: number };
};

function walk(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const p = join(dir, name);
    return statSync(p).isDirectory() ? walk(p) : /\.(ts|tsx|mts)$/.test(name) && !/\.test\.tsx?$/.test(name) ? [p] : [];
  });
}

function code(): CodeResult {
  const count = (files: string[]) => files.reduce((n, f) => n + readFileSync(f, "utf8").split("\n").length, 0);
  const screens = [...walk("src/app"), ...walk("src/components")];
  const logic = walk("src/lib").filter((f) => !f.startsWith(join("src", "lib", "engine")));
  const engine = walk(join("src", "lib", "engine"));
  let calls = 0;
  let withCalls = 0;
  const sizes: { file: string; lines: number }[] = [];
  for (const f of screens) {
    const text = readFileSync(f, "utf8");
    const n = (text.match(/\.(from|rpc)\(\s*["'`]/g) ?? []).length + (text.match(/\.storage\s*\.from\(/g) ?? []).length;
    calls += n;
    if (n) withCalls++;
    sizes.push({ file: f, lines: text.split("\n").length });
  }
  sizes.sort((a, b) => b.lines - a.lines);
  return {
    lines: { screens: count(screens), logic: count(logic), engine: count(engine) },
    supabaseCallsInScreens: calls,
    screenFilesWithCalls: withCalls,
    screenFilesOver500: sizes.filter((s) => s.lines > 500).length,
    screenFilesOver700: sizes.filter((s) => s.lines > 700).map((s) => `${s.file} (${s.lines})`),
    biggestScreenFile: sizes[0],
  };
}

const table = (head: string[], rows: (string | number)[][]) => {
  const widths = head.map((h, i) => Math.max(h.length, ...rows.map((r) => String(r[i]).length)));
  const line = (r: (string | number)[]) => r.map((c, i) => String(c).padEnd(widths[i])).join("  ");
  return [line(head), widths.map((w) => "-".repeat(w)).join("  "), ...rows.map(line)].join("\n");
};

const when = new Date();
const result: Record<string, unknown> = { measuredAt: when.toISOString(), base: BASE, tries: TRIES, label: LABEL || null };

if (!flag("no-pages")) {
  console.log(`Pages on ${BASE} (${TRIES} tries each):`);
  const p = await pages();
  result.pages = p;
  console.log(table(["Page", "Best", "Median", "Worst", "KB", "Status"], p.map((r) => [r.name, `${r.best} ms`, `${r.median} ms`, `${r.worst} ms`, Math.round(r.bytes / 1024), r.status])));
}
if (!flag("no-db")) {
  console.log("\nDatabase (pg_stat_statements):");
  const d = await database();
  if (d) {
    result.db = d;
    console.log(`Stats since ${d.since ?? "unknown"}`);
    console.log(table(["Function", "Calls", "Average", "Worst"], d.functions.map((r) => [r.name, r.calls, `${r.avgMs} ms`, `${r.worstMs} ms`])));
  }
}
if (flag("bundle")) {
  console.log("\nJavaScript before a page can respond (gzipped):");
  const b = bundles();
  if (b) {
    result.bundle = b;
    console.log(table(["Route", "KB gz"], b.map((r) => [r.route, r.gzipKb])));
  }
}
if (!flag("no-code")) {
  const c = code();
  result.code = c;
  console.log(
    `\nCode: ${c.lines.screens} lines in screens, ${c.lines.logic} in logic, ${c.lines.engine} in the engine. ` +
      `${c.supabaseCallsInScreens} Supabase calls in ${c.screenFilesWithCalls} screen files. ` +
      `${c.screenFilesOver500} screen files over 500 lines; biggest ${c.biggestScreenFile.file} (${c.biggestScreenFile.lines}).`,
  );
}

mkdirSync("perf", { recursive: true });
const file = join("perf", `${when.toISOString().slice(0, 10)}${LABEL ? `-${LABEL}` : ""}.json`);
writeFileSync(file, JSON.stringify(result, null, 2) + "\n");
console.log(`\nSaved ${file}`);
