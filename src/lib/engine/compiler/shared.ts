// Shared-pieces report (David, Nov 30, 2026): finds pieces that several card scripts write out by
// hand, so an engine round can turn them into one named, shared rules piece that every card calls.
// - Inline tokens: a token defined inside a script whose name is a built-in token, or whose same
//   definition appears in 2+ scripts.
// - Repeated abilities: the same ability (ignoring its printed text) written out in 3+ scripts.
//   Keyword abilities and plain "{T}: Add one mana" abilities are already shared, so they are left out.

type Json = null | boolean | number | string | Json[] | { [k: string]: Json };

export interface ScriptFile {
  oracleId: string;
  name: string;
  faces: { abilities?: Json[] }[];
}

export interface SharedFind {
  kind: "builtInToken" | "repeatedToken" | "repeatedAbility";
  label: string;
  cards: string[];
  sample: string;
}

/** Stable JSON: keys sorted, printed text and ids dropped, so two hand-written copies compare equal. */
export function signature(x: Json): string {
  const norm = (v: Json): Json => {
    if (Array.isArray(v)) return v.map(norm);
    if (v && typeof v === "object") {
      const out: { [k: string]: Json } = {};
      for (const k of Object.keys(v).sort()) {
        if (k === "text" || k === "reminder" || k === "id" || k === "comment") continue;
        out[k] = norm(v[k]);
      }
      return out;
    }
    return v;
  };
  return JSON.stringify(norm(x));
}

function tokensIn(x: Json, found: Json[]): void {
  if (Array.isArray(x)) {
    for (const v of x) tokensIn(v, found);
    return;
  }
  if (!x || typeof x !== "object") return;
  for (const [k, v] of Object.entries(x)) {
    if ((k === "token" || k === "tokens") && v && typeof v === "object") {
      for (const t of Array.isArray(v) ? v : [v]) {
        if (t && typeof t === "object" && !Array.isArray(t) && typeof t.name === "string" && Array.isArray(t.types)) found.push(t);
      }
    }
    tokensIn(v, found);
  }
}

/** Already one shared piece: a keyword ability, or a plain "{T}: Add one mana" ability. */
function isPlainKeyword(a: Json): boolean {
  if (!a || typeof a !== "object" || Array.isArray(a)) return false;
  if (a.kind === "piece") return true;
  if (a.kind === "keyword" || (a.keyword !== undefined && a.kind === undefined)) return true;
  const keys = Object.keys(a).filter((k) => k !== "text");
  return a.kind === "mana" && a.cost === "tap" && typeof a.add === "string" && keys.length === 3;
}

export function sharedReport(scripts: ScriptFile[], builtInTokens: string[], minAbilityCards = 3): SharedFind[] {
  const builtIn = new Set(builtInTokens);
  const tokens = new Map<string, { label: string; cards: Set<string>; sample: string }>();
  const abilities = new Map<string, { cards: Set<string>; sample: string }>();
  const finds: SharedFind[] = [];
  const builtInHits = new Map<string, Set<string>>();

  for (const s of scripts) {
    const found: Json[] = [];
    tokensIn(s.faces as unknown as Json, found);
    for (const t of found) {
      const name = (t as { name: string }).name;
      if (builtIn.has(name)) (builtInHits.get(name) ?? builtInHits.set(name, new Set()).get(name)!).add(s.name);
      const sig = signature(t);
      const e = tokens.get(sig) ?? { label: name, cards: new Set<string>(), sample: sig };
      e.cards.add(s.name);
      tokens.set(sig, e);
    }
    for (const f of s.faces) {
      for (const a of f.abilities ?? []) {
        if (isPlainKeyword(a)) continue;
        const sig = signature(a);
        const e = abilities.get(sig) ?? { cards: new Set<string>(), sample: sig };
        e.cards.add(s.name);
        abilities.set(sig, e);
      }
    }
  }

  for (const [name, cards] of builtInHits) finds.push({ kind: "builtInToken", label: name, cards: [...cards].sort(), sample: "" });
  for (const e of tokens.values()) {
    if (e.cards.size >= 2 && !builtIn.has(e.label)) finds.push({ kind: "repeatedToken", label: e.label, cards: [...e.cards].sort(), sample: e.sample });
  }
  for (const e of abilities.values()) {
    if (e.cards.size >= minAbilityCards) finds.push({ kind: "repeatedAbility", label: e.sample.slice(0, 80), cards: [...e.cards].sort(), sample: e.sample });
  }
  const order = { builtInToken: 0, repeatedToken: 1, repeatedAbility: 2 };
  return finds.sort((a, b) => order[a.kind] - order[b.kind] || b.cards.length - a.cards.length || a.label.localeCompare(b.label));
}

export function formatShared(finds: SharedFind[]): string {
  const out = ["# Shared pieces report", "", "Pieces several card scripts write out by hand. Each is a candidate for one named, shared rules piece in the next engine round (`npm run compiler -- shared`).", ""];
  const section = (kind: SharedFind["kind"], title: string) => {
    const list = finds.filter((f) => f.kind === kind);
    out.push(`## ${title} (${list.length})`, "");
    if (!list.length) out.push("None.", "");
    for (const f of list) {
      out.push(`- **${f.label}** in ${f.cards.length} cards: ${f.cards.slice(0, 12).join(", ")}${f.cards.length > 12 ? ", …" : ""}`);
      if (f.sample && kind !== "repeatedAbility") out.push(`  - \`${f.sample.slice(0, 200)}\``);
      if (kind === "repeatedAbility") out.push(`  - \`${f.sample.slice(0, 300)}\``);
    }
    out.push("");
  };
  section("builtInToken", "Built-in tokens defined by hand");
  section("repeatedToken", "Same token defined in 2+ scripts");
  section("repeatedAbility", "Same ability written in 3+ scripts");
  return out.join("\n");
}
