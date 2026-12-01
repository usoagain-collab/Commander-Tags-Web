// The card compiler (rules engine PR 6). Plan: the Claude Doc "Deck Genome Table", tab 2; how to run a
// batch: docs/compiler/README.md.
//
//   npm run compiler -- export [N]        top N cards by EDHREC rank (default 500) from card_faces into
//                                         engine-cards/queue.json and printed.json (needs SUPABASE_DB_URL)
//   npm run compiler -- export --from F   the same from a JSON file of rows (see EXPORT_SQL), no database
//   npm run compiler -- next --manual --split K   the cards in manual.json again (after an engine round), with what each was missing
//   npm run compiler -- next [N] [--split K]  the next N queued cards as a work packet (engine-cards/work/next.json),
//                                         or as packets of K (work/batch-01.json ...)
//   npm run compiler -- check --batch F   checks only the cards in a work packet, with every problem in full
//   npm run compiler -- check [--push]    checks every card, writes engine-cards/report.json and prints the
//                                         report; --push also upserts card_script_status (SUPABASE_DB_URL)
//   npm run compiler -- tidy              after a batch: work/*.manual.json into manual.json, manual cards'
//                                         tests to manual-tests/
//   npm run compiler -- spot [N] [--seed S] [--keep]  N random passing cards (--keep: same cards as the sheet) for the hands-on spot check
//                                         (docs/compiler/spot-check.md)
//   npm run compiler -- shared            abilities still written out in 3+ scripts (docs/compiler/shared.md)
//   npm run compiler -- pieces            rewrites scripts to call shared pieces (lang/pieces.ts) where they match
//   npm run compiler -- api [N]           writer and tester passes through the Anthropic API (ANTHROPIC_API_KEY);
//                                         not for use until David approves the API bill (docs/engine-terms.md)
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { buildPool, oracleSource, type ManualRecord, type Printed, type QueueEntry } from "../../src/lib/engine/compiler/catalog.ts";
import { checkCard, formatReport, report, type CardResult } from "../../src/lib/engine/compiler/check.ts";
import type { CardTests } from "../../src/lib/engine/lang/scenario.ts";
import { formatShared, sharedReport, type ScriptFile } from "../../src/lib/engine/compiler/shared.ts";
import { BUILT_IN_TOKENS } from "../../src/lib/engine/lang/tokens.ts";
import { matchPiece } from "../../src/lib/engine/lang/pieces.ts";
import type { JsonObject } from "../../src/lib/engine/lang/script-types.ts";
import { LANGUAGE_VERSION } from "../../src/lib/engine/lang/script-types.ts";
import { ENGINE_VERSION } from "../../src/lib/engine/version.ts";
import type { Layout } from "../../src/lib/engine/types.ts";

const ROOT = join(import.meta.dirname, "../../engine-cards");
const readJson = <T,>(f: string, fallback: T): T => (existsSync(f) ? JSON.parse(readFileSync(f, "utf8")) : fallback);
const writeJson = (f: string, v: unknown) => writeFileSync(f, JSON.stringify(v, null, 2) + "\n");
export const hash = (text: string) => createHash("sha256").update(text).digest("hex").slice(0, 16);

/** Rows for `export --from`: what this query returns, as a JSON array. */
export const EXPORT_SQL = `
select c.oracle_id, c.name, c.layout, c.edhrec_rank,
  (select jsonb_agg(jsonb_strip_nulls(jsonb_build_object('name', f.name, 'manaCost', f.mana_cost, 'typeLine', f.type_line,
     'oracleText', f.oracle_text, 'power', f.power, 'toughness', f.toughness, 'loyalty', f.loyalty, 'defense', f.defense,
     'colors', f.colors)) order by f.face_index) from public.card_faces f where f.oracle_id = c.oracle_id) as faces
from public.cards c
where c.commander_legal and c.edhrec_rank is not null
order by c.edhrec_rank limit $1`;

type Row = { oracle_id: string; name: string; layout: Layout; edhrec_rank: number; faces: Printed["faces"] | null };

function readAll() {
  const printed: Printed[] = readJson(join(ROOT, "printed.json"), []);
  const queue: QueueEntry[] = readJson(join(ROOT, "queue.json"), []);
  const manual: ManualRecord[] = readJson(join(ROOT, "manual.json"), []);
  const scripts = new Map<string, unknown>();
  const suites = new Map<string, CardTests>();
  for (const d of readdirSync(ROOT, { withFileTypes: true }).filter((x) => x.isDirectory() && /^[0-9a-f]{2}$/.test(x.name))) {
    for (const f of readdirSync(join(ROOT, d.name))) {
      const v = JSON.parse(readFileSync(join(ROOT, d.name, f), "utf8"));
      if (f.endsWith(".test.json")) suites.set(v.card, v);
      else if (f.endsWith(".json")) scripts.set(v.oracleId, v);
    }
  }
  return { printed, queue, manual, scripts, suites };
}

async function exportCards(args: string[]) {
  const from = args.indexOf("--from");
  const n = Number(args.find((a) => /^\d+$/.test(a)) ?? 500);
  let rows: Row[];
  if (from >= 0) rows = JSON.parse(readFileSync(args[from + 1], "utf8"));
  else {
    const url = process.env.SUPABASE_DB_URL;
    if (!url) throw new Error("SUPABASE_DB_URL is not set (or use --from <file>)");
    const pg = (await import("pg")).default;
    const client = new pg.Client({ connectionString: url, ssl: { rejectUnauthorized: false } });
    await client.connect();
    rows = (await client.query<Row>(EXPORT_SQL, [n])).rows;
    await client.end();
  }
  const missingFaces = rows.filter((r) => !r.faces?.length);
  if (missingFaces.length) throw new Error(`no card_faces rows for ${missingFaces.length} cards (run the nightly import): ${missingFaces.slice(0, 5).map((r) => r.name).join(", ")}`);
  const { printed } = readAll();
  const byId = new Map(printed.map((p) => [p.oracleId, p]));
  for (const r of rows) byId.set(r.oracle_id, { oracleId: r.oracle_id, name: r.name, layout: r.layout, faces: r.faces! });
  const queue: QueueEntry[] = rows.map((r) => ({ rank: r.edhrec_rank, oracleId: r.oracle_id, name: r.name }));
  writeJson(join(ROOT, "printed.json"), [...byId.values()].sort((a, b) => a.name.localeCompare(b.name)));
  writeJson(join(ROOT, "queue.json"), queue);
  console.log(`${queue.length} cards queued; printed.json has ${byId.size} cards`);
}

/** The next N queued cards with no script and no manual record, in queue order. */
function next(args: string[]) {
  const n = Number(args.find((a, i) => /^\d+$/.test(a) && args[i - 1] !== "--split") ?? 25);
  const { printed, queue, manual, scripts } = readAll();
  const byId = new Map(printed.map((p) => [p.oracleId, p]));
  const done = new Set([...scripts.keys(), ...manual.map((m) => m.oracleId)]);
  // --manual (engine 0.33.0): the manual cards again, after an engine round, each with what it was missing
  const again = args.includes("--manual") ? new Map(manual.map((m) => [m.oracleId, m])) : null;
  const pick = again ? queue.filter((q) => again.has(q.oracleId) && !scripts.has(q.oracleId)) : queue.filter((q) => !done.has(q.oracleId)).slice(0, n);
  const cards = pick.map((q) => ({ ...byId.get(q.oracleId)!, rank: q.rank, oracleHash: hash(oracleSource(byId.get(q.oracleId)!)), ...(again ? { wasManual: { missing: again.get(q.oracleId)!.missing, why: again.get(q.oracleId)!.why } } : {}) }));
  mkdirSync(join(ROOT, "work"), { recursive: true });
  // --split K: packets of K cards (batch-01.json, batch-02.json ...), one per writer and tester session
  const k = args.indexOf("--split");
  if (k < 0) {
    writeJson(join(ROOT, "work", "next.json"), cards);
    console.log(`${cards.length} cards in engine-cards/work/next.json: ${cards.map((c) => c.name).join(" | ")}`);
    return;
  }
  const size = Number(args[k + 1]);
  // like cards together, so one writer sees one family of patterns (lands, mana rocks, removal ...)
  const kind = (c: Printed) => {
    const t = c.faces[0].typeLine;
    return ["Land", "Creature", "Artifact", "Enchantment", "Instant", "Sorcery", "Planeswalker"].findIndex((x) => t.includes(x)) >>> 0;
  };
  cards.sort((a, b) => kind(a) - kind(b) || a.rank - b.rank);
  for (let i = 0; i * size < cards.length; i++) {
    const f = `batch-${String(i + 1).padStart(2, "0")}.json`;
    writeJson(join(ROOT, "work", f), cards.slice(i * size, (i + 1) * size));
    console.log(`${f}: ${cards.slice(i * size, (i + 1) * size).map((c) => c.name).join(" | ")}`);
  }
}

function checkAll(): CardResult[] {
  const { printed, manual, scripts, suites } = readAll();
  const pool = buildPool(printed, scripts);
  const manualById = new Map(manual.map((m) => [m.oracleId, m]));
  return printed.map((p) => checkCard(pool, p, scripts.get(p.oracleId), suites.get(p.oracleId), manualById.get(p.oracleId)));
}

async function check(args: string[]) {
  const t0 = Date.now();
  const { queue, printed, scripts, manual } = readAll();
  const b = args.indexOf("--batch");
  if (b >= 0) {
    // one batch only: every problem in full, for the writer's retry loop
    const ids = new Set((JSON.parse(readFileSync(args[b + 1], "utf8")) as { oracleId: string }[]).map((c) => c.oracleId));
    const mine = checkAll().filter((r) => ids.has(r.oracleId));
    for (const r of mine) console.log(`${r.status.padEnd(9)} ${r.name}${r.problems.length ? `\n  - ${r.problems.join("\n  - ")}` : ""}`);
    console.log(`\n${formatReport(report(mine))}`);
    return;
  }
  const results = checkAll();
  const inQueue = new Set(queue.map((q) => q.oracleId));
  const queued = results.filter((r) => inQueue.has(r.oracleId));
  const rep = report(queued);
  writeJson(join(ROOT, "report.json"), {
    engineVersion: ENGINE_VERSION,
    languageVersion: LANGUAGE_VERSION,
    queue: rep,
    allCards: report(results),
    failed: results.filter((r) => r.status === "failed").map((r) => ({ name: r.name, problems: r.problems })),
  });
  console.log(formatReport(rep));
  const failed = results.filter((r) => r.status === "failed");
  if (failed.length) console.log(`\nFailed:\n${failed.map((r) => `- ${r.name}: ${r.problems.join(" | ")}`).join("\n")}`);
  console.log(`\nChecked ${results.length} cards in ${((Date.now() - t0) / 1000).toFixed(1)} s`);

  if (args.includes("--push")) {
    const url = process.env.SUPABASE_DB_URL;
    if (!url) throw new Error("SUPABASE_DB_URL is not set");
    const byId = new Map(printed.map((p) => [p.oracleId, p]));
    const attempts = new Map(manual.map((m) => [m.oracleId, m.attempts]));
    const rows = results.map((r) => ({
      oracle_id: r.oracleId,
      status: r.status,
      script_hash: scripts.has(r.oracleId) ? hash(JSON.stringify(scripts.get(r.oracleId))) : null,
      language_version: LANGUAGE_VERSION,
      engine_version: ENGINE_VERSION,
      missing_blocks: r.missing,
      attempts: attempts.get(r.oracleId) ?? (r.status === "queued" ? 0 : 1),
      oracle_hash: hash(oracleSource(byId.get(r.oracleId)!)),
    }));
    const pg = (await import("pg")).default;
    const client = new pg.Client({ connectionString: url, ssl: { rejectUnauthorized: false } });
    await client.connect();
    await client.query(
      `insert into public.card_script_status (oracle_id, status, script_hash, language_version, engine_version, missing_blocks, attempts, oracle_hash)
       select oracle_id, status, script_hash, language_version, engine_version, missing_blocks, attempts, oracle_hash
       from jsonb_to_recordset($1::jsonb) as r(oracle_id uuid, status text, script_hash text, language_version text, engine_version text, missing_blocks text[], attempts smallint, oracle_hash text)
       on conflict (oracle_id) do update set status = excluded.status, script_hash = excluded.script_hash, language_version = excluded.language_version,
         engine_version = excluded.engine_version, missing_blocks = excluded.missing_blocks, attempts = excluded.attempts, oracle_hash = excluded.oracle_hash, updated_at = now()`,
      [JSON.stringify(rows)],
    );
    await client.end();
    console.log(`card_script_status: ${rows.length} rows upserted`);
  }
}

/**
 * After a batch: adds the writers' work/*.manual.json records to manual.json, and moves the tester's games for manual cards to manual-tests/, kept for when the
 * missing blocks land. A manual card's script, if one was left behind, is removed.
 */
/** Missing-block names that writers spelled two ways: the tally counts them as one. */
const ALIASES: Record<string, string> = {
  "needs: mana ability with an effect": "needs: mana ability with an extra effect",
  "needs: X in activated ability costs": "needs: X in activated costs",
  "needs: copy spell trigger": "needs: copy a spell trigger",
  "needs: look at the top of your library any time": "needs: look at the top card any time",
  "needs: change targets": "needs: change the target of a spell or ability",
};

function tidy() {
  const manualFile = join(ROOT, "manual.json");
  const manual: ManualRecord[] = readJson(manualFile, []);
  const byId = new Map(manual.map((m) => [m.oracleId, m]));
  const work = join(ROOT, "work");
  const scriptOf = (id: string) => join(ROOT, id.slice(0, 2), `${id}.json`);
  // A card with a script stays scripted: a manual record never deletes a script (a card that was manual once and
  // got scripted when its block landed would otherwise be undone by its old record). Merged work files are renamed
  // to .merged so they are read once.
  let kept = 0;
  for (const f of existsSync(work) ? readdirSync(work).filter((x) => x.endsWith(".manual.json")).sort() : []) {
    for (const m of readJson<ManualRecord[]>(join(work, f), [])) {
      if (existsSync(scriptOf(m.oracleId))) kept++;
      else byId.set(m.oracleId, m);
    }
    renameSync(join(work, f), join(work, f.replace(/\.manual\.json$/, ".manual.merged")));
  }
  for (const id of [...byId.keys()]) if (existsSync(scriptOf(id))) byId.delete(id);
  let moved = 0;
  for (const m of byId.values()) {
    const dir = join(ROOT, m.oracleId.slice(0, 2));
    const test = join(dir, `${m.oracleId}.test.json`);
    if (existsSync(test)) {
      const to = join(ROOT, "manual-tests", m.oracleId.slice(0, 2));
      mkdirSync(to, { recursive: true });
      renameSync(test, join(to, `${m.oracleId}.test.json`));
      moved++;
    }
  }
  if (kept) console.log(`${kept} manual records skipped: those cards have scripts`);
  const out = [...byId.values()]
    .map((m) => ({ ...m, missing: [...new Set(m.missing.map((x) => ALIASES[x] ?? x))] }))
    .sort((a, b) => a.name.localeCompare(b.name));
  writeJson(manualFile, out);
  console.log(`manual.json: ${out.length} cards; ${moved} test files moved to manual-tests/`);
}

/** One ability's cost in plain words, so a reader doesn't have to know that "tap" means {T} or what cycling adds. */
function costLine(a: Record<string, unknown>): string | null {
  const part = (p: unknown): string => {
    if (p === "tap") return "{T}";
    if (p === "untap") return "{Q}";
    if (typeof p === "string") return p.replace(/^tap$/, "{T}");
    const o = p as Record<string, unknown>;
    if ("payLife" in o) return `pay ${JSON.stringify(o.payLife)} life`;
    const verb = Object.keys(o)[0];
    const what = (o[verb] as { object?: string }) ?? {};
    const it = what.object === "self" ? "this" : "a chosen " + JSON.stringify(what).replace(/[{}"]/g, "").slice(0, 60);
    return `${verb} ${it}`;
  };
  const addWords = (x: unknown): string => {
    const o = x as { oneOf?: string[] };
    if (o && Array.isArray(o.oneOf)) return o.oneOf.map((c) => `{${c}}`).join(" or ");
    return typeof x === "string" ? x : JSON.stringify(x).replace(/"/g, "");
  };
  const words = (c: unknown) => (Array.isArray(c) ? c : [c]).map(part).join(", ");
  const KEYWORD_EXTRA: Record<string, string> = { cycling: "discard this card", ninjutsu: "return an unblocked attacker you control", equip: "(sorcery speed)" };
  if (a.kind === "mana") return `Mana ability: ${a.cost === undefined ? "(no cost)" : words(a.cost)}: add ${addWords(a.add)}${a.if ? " (only while a condition holds)" : ", no condition"}`;
  if (a.kind === "activated") return `Activated ability: ${a.cost === undefined ? "(no cost)" : words(a.cost)}${a.timing === "sorcery" ? " (sorcery speed)" : ""}`;
  if (a.kind === "keyword" && a.cost !== undefined) {
    const extra = KEYWORD_EXTRA[a.keyword as string];
    return `${a.keyword} ${words(a.cost)}${extra ? (extra.startsWith("(") ? " " + extra : `: pay ${words(a.cost)} and ${extra}`) : ""}`;
  }
  return null;
}

/**
 * The hands-on gate (tab 7): N random automated cards from the queue (seeded, so the same sheet comes back), each
 * with its rules text, its script and the names of its test games, for a person to read against the rules and
 * rulings. Writes docs/compiler/spot-check.md.
 */
function spot(args: string[]) {
  const n = Number(args.find((a) => /^\d+$/.test(a)) ?? 25);
  const seedAt = args.indexOf("--seed");
  let seed = seedAt >= 0 ? Number(args[seedAt + 1]) : 6;
  const rand = () => ((seed = (seed * 1103515245 + 12345) % 2147483648) / 2147483648);
  const { queue, printed, scripts, suites } = readAll();
  const inQueue = new Set(queue.map((q) => q.oracleId));
  const passing = checkAll().filter((r) => r.status === "automated" && inQueue.has(r.oracleId));
  const picks: CardResult[] = [];
  const left = [...passing];
  const sheet = join(ROOT, "../docs/compiler/spot-check.md");
  if (args.includes("--keep") && existsSync(sheet)) {
    // the same cards as the sheet already there (after a fix, or to reprint it in a new layout)
    const names = [...readFileSync(sheet, "utf8").matchAll(/^## \d+\. (.+)$/gm)].map((m) => m[1]);
    for (const name of names) {
      const r = passing.find((x) => x.name === name);
      if (r) picks.push(r);
      else console.log(`${name} no longer passes; left out`);
    }
  }
  while (picks.length < n && left.length && !args.includes("--keep")) picks.push(left.splice(Math.floor(rand() * left.length), 1)[0]);
  picks.sort((a, b) => a.name.localeCompare(b.name));
  const byId = new Map(printed.map((p) => [p.oracleId, p]));
  const out = [
    "# Card compiler spot check (PR 6)",
    "",
    `${picks.length} cards picked at random from the ${passing.length} that pass (seed ${seedAt >= 0 ? args[seedAt + 1] : 6}). For each: read the`,
    "rules text and the card's Scryfall rulings, then the script and the tests. Mark it right or wrong; a wrong card",
    "gets a test that would have caught it. Gate: at most 1 wrong.",
    "",
  ];
  picks.forEach((r, i) => {
    const p = byId.get(r.oracleId)!;
    out.push(`## ${i + 1}. ${p.name}`, "", `Scryfall: https://scryfall.com/search?q=oracleid%3A${p.oracleId}`, "");
    for (const f of p.faces) out.push(`**${f.name}** ${f.manaCost ?? ""} · ${f.typeLine}`, "", "> " + (f.oracleText ?? "(no rules text)").replace(/\n/g, "\n> "), "");
    const faces = (scripts.get(r.oracleId) as { faces: { abilities?: Record<string, unknown>[] }[] }).faces;
    const costs = faces.flatMap((f) => (f.abilities ?? []).map(costLine).filter((x): x is string => !!x));
    if (costs.length) out.push("Costs as the engine reads them:", ...costs.map((c) => `- ${c}`), "");
    out.push("Tests:", ...(suites.get(r.oracleId)?.tests ?? []).map((t) => `- ${t.name}${t.pending ? " (pending)" : ""}`), "");
    out.push("<details><summary>Script</summary>", "", "```json", JSON.stringify((scripts.get(r.oracleId) as { faces: unknown }).faces, null, 1), "```", "</details>", "", "Right / wrong: ____", "");
  });
  writeFileSync(join(ROOT, "../docs/compiler/spot-check.md"), out.join("\n"));
  console.log(`docs/compiler/spot-check.md: ${picks.length} cards`);
}

// Shared pieces (David, Nov 30, 2026): run after each batch; finds go into the next engine round.
function shared() {
  const scripts: ScriptFile[] = [];
  for (const dir of readdirSync(ROOT)) {
    if (!/^[0-9a-f]{2}$/.test(dir)) continue;
    for (const f of readdirSync(join(ROOT, dir))) {
      if (!f.endsWith(".json") || f.endsWith(".test.json")) continue;
      scripts.push(JSON.parse(readFileSync(join(ROOT, dir, f), "utf8")) as ScriptFile);
    }
  }
  const finds = sharedReport(scripts, Object.keys(BUILT_IN_TOKENS));
  writeFileSync(join(ROOT, "../docs/compiler/shared.md"), formatShared(finds) + "\n");
  const n = (k: string) => finds.filter((f) => f.kind === k).length;
  console.log(`docs/compiler/shared.md: ${scripts.length} scripts; built-in tokens by hand ${n("builtInToken")}, repeated tokens ${n("repeatedToken")}, repeated abilities ${n("repeatedAbility")}`);
}

// engine 0.33.0: rewrite scripts to call shared pieces (src/lib/engine/lang/pieces.ts) wherever an ability says
// exactly what a piece says. The expanded script is unchanged, so tests and hashes stay the same.
function pieces() {
  const counts = new Map<string, number>();
  let files = 0;
  const rewrite = (list: unknown): boolean => {
    if (!Array.isArray(list)) return false;
    let changed = false;
    list.forEach((a, i) => {
      if (!a || typeof a !== "object" || (a as { kind?: unknown }).kind === "piece") return;
      const ref = matchPiece(a as JsonObject);
      if (!ref) return;
      list[i] = ref;
      counts.set(String(ref.piece), (counts.get(String(ref.piece)) ?? 0) + 1);
      changed = true;
    });
    return changed;
  };
  for (const dir of readdirSync(ROOT)) {
    if (!/^[0-9a-f]{2}$/.test(dir)) continue;
    for (const f of readdirSync(join(ROOT, dir))) {
      if (!f.endsWith(".json") || f.endsWith(".test.json")) continue;
      const file = join(ROOT, dir, f);
      const s = JSON.parse(readFileSync(file, "utf8")) as { faces: { abilities?: unknown[] }[]; tokens?: { abilities?: unknown[] }[] };
      let changed = false;
      for (const face of s.faces) changed = rewrite(face.abilities) || changed;
      for (const t of s.tokens ?? []) changed = rewrite(t.abilities) || changed;
      if (changed) {
        writeJson(file, s);
        files++;
      }
    }
  }
  console.log(`${files} scripts now call shared pieces:`);
  for (const [k, v] of [...counts].sort((a, b) => b[1] - a[1])) console.log(`  ${v} ${k}`);
}

const [cmd, ...rest] = process.argv.slice(2);
const commands: Record<string, (a: string[]) => unknown> = {
  export: exportCards,
  next,
  check,
  tidy,
  spot,
  shared,
  pieces,
  api: async (a) => (await import("./api-runner.mts")).runApi(a),
};
if (!commands[cmd]) {
  console.log("Usage: npm run compiler -- export [N] | export --from <file> | next [N] | check [--push] | tidy | spot [N] | shared | pieces | api [N]");
  process.exit(1);
}
await commands[cmd](rest);
