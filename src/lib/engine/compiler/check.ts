// The engine check (card compiler step 4): is a card's script valid, and do the tester's games pass with it?
// Pure: the compiler script and the card gate both call it with the parsed files.

import { runScenario, type CardTests } from "../lang/scenario";
import { formatErrors } from "../lang/validate";
import type { ManualRecord, Pool, Printed } from "./catalog";

export type CardStatus = "automated" | "manual" | "failed" | "queued";

export type CardResult = {
  oracleId: string;
  name: string;
  status: CardStatus;
  /** Why it isn't automated: schema errors, failed checks, missing tests. */
  problems: string[];
  /** For manual cards: the blocks the language lacks. */
  missing: string[];
  tests: number;
  passed: number;
};

/** Words in a script's notes that mean it doesn't really do what the card says (card-language.md, "fit"). */
const APPROXIMATE = /approximat/i;

export function checkCard(
  pool: Pool,
  card: Printed,
  script: unknown,
  suite: CardTests | undefined,
  manual: ManualRecord | undefined,
): CardResult {
  const base = { oracleId: card.oracleId, name: card.name, problems: [] as string[], missing: [] as string[], tests: 0, passed: 0 };
  if (script === undefined) {
    if (manual) return { ...base, status: "manual", missing: manual.missing };
    return { ...base, status: "queued" };
  }
  const bad = pool.invalid.get(card.oracleId);
  if (bad) return { ...base, status: "failed", problems: formatErrors(bad).split("\n") };
  const notes = (script as { notes?: string }).notes ?? "";
  if (APPROXIMATE.test(notes)) base.problems.push(`notes say it is an approximation: ${notes}`);
  const running = (suite?.tests ?? []).filter((t) => !t.pending);
  base.tests = running.length;
  if (running.length < 2) base.problems.push(`needs 2 or more tests that run (has ${running.length})`);
  for (const t of running) {
    const r = runScenario(pool.pool, t);
    const fails = [...r.failures];
    const notYet = r.events.filter((e) => e.type === "notYet");
    if (notYet.length) fails.push(`reaches a block this engine doesn't run yet: ${[...new Set(notYet.map((e) => (e as { block: string }).block))].join(", ")}`);
    if (fails.length) base.problems.push(`test "${t.name}": ${fails.join("; ")}`);
    else base.passed++;
  }
  return { ...base, status: base.problems.length ? "failed" : "automated" };
}

export type Report = {
  total: number;
  attempted: number;
  automated: number;
  manual: number;
  failed: number;
  queued: number;
  passRate: number;
  /** Top missing blocks: how many cards name each, and how many would be done with that block alone. */
  missing: { block: string; cards: number; alone: number }[];
};

export function report(results: CardResult[], top = 20): Report {
  const n = (s: CardStatus) => results.filter((r) => r.status === s).length;
  const attempted = results.length - n("queued");
  const tally = new Map<string, { cards: number; alone: number }>();
  for (const r of results) {
    if (r.status !== "manual") continue;
    for (const m of new Set(r.missing)) {
      const t = tally.get(m) ?? { cards: 0, alone: 0 };
      t.cards++;
      if (new Set(r.missing).size === 1) t.alone++;
      tally.set(m, t);
    }
  }
  const missing = [...tally].map(([block, t]) => ({ block, ...t })).sort((a, b) => b.cards - a.cards || b.alone - a.alone || a.block.localeCompare(b.block));
  return {
    total: results.length,
    attempted,
    automated: n("automated"),
    manual: n("manual"),
    failed: n("failed"),
    queued: n("queued"),
    passRate: attempted ? n("automated") / attempted : 0,
    missing: missing.slice(0, top),
  };
}

export function formatReport(r: Report): string {
  const pct = (x: number) => `${Math.round(x * 1000) / 10}%`;
  const lines = [
    `Cards: ${r.total} (attempted ${r.attempted}, still queued ${r.queued})`,
    `Automated: ${r.automated} · Manual: ${r.manual} · Failed: ${r.failed}`,
    `Pass rate: ${pct(r.passRate)} of attempted`,
    "",
    "Top missing blocks (cards that name it · cards it alone would finish):",
    ...r.missing.map((m, i) => `${String(i + 1).padStart(2)}. ${m.block}: ${m.cards} · ${m.alone}`),
  ];
  return lines.join("\n");
}
