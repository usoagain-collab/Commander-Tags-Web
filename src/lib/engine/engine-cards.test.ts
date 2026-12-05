// Card gates (PR 2, the card language dg-card/1; PR 6, the card compiler):
//   1. every scripted card passes its tests, and each has 2 or more tests that run now;
//   2. every script passes the schema check, and bad scripts are refused with clear errors;
//   3. together the cards use every core block and every keyword at least once;
//   4. every card the compiler took on is either scripted or listed as manual with the blocks it needs,
//      and each script names the oracle text it was written from (oracleHash), so errata shows up here.
// Scripts and tests live in engine-cards/<first two characters of oracle id>/<oracle id>(.test).json.
// engine-cards/printed.json holds the printed faces (exported from card_faces by `npm run compiler -- export`).
/* eslint-disable @typescript-eslint/no-explicit-any -- reading JSON files */

import { createHash } from "node:crypto";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { buildPool, oracleSource, type ManualRecord, type Printed } from "./compiler/catalog";
import { checkCard } from "./compiler/check";
import { CORE_BLOCKS, KEYWORD_NAMES, BLOCK_BY_NAME } from "./lang/blocks";
import { type CardTests } from "./lang/scenario";
import type { CardScript, Json } from "./lang/script-types";
import { formatErrors, validateScript } from "./lang/validate";

const ROOT = join(__dirname, "../../../engine-cards");

const printed: Printed[] = JSON.parse(readFileSync(join(ROOT, "printed.json"), "utf8"));
const manual: ManualRecord[] = JSON.parse(readFileSync(join(ROOT, "manual.json"), "utf8"));
const manualById = new Map(manual.map((m) => [m.oracleId, m]));

const files = readdirSync(ROOT, { withFileTypes: true })
  .filter((d) => d.isDirectory() && /^[0-9a-f]{2}$/.test(d.name))
  .flatMap((d) => readdirSync(join(ROOT, d.name)).map((f) => join(ROOT, d.name, f)));
const scriptFiles = files.filter((f) => f.endsWith(".json") && !f.endsWith(".test.json"));
const testFiles = files.filter((f) => f.endsWith(".test.json"));

const scripts = new Map<string, { file: string; raw: unknown }>();
for (const f of scriptFiles) {
  const raw = JSON.parse(readFileSync(f, "utf8"));
  scripts.set(raw.oracleId, { file: f, raw });
}
const pool = buildPool(printed, new Map([...scripts].map(([id, s]) => [id, s.raw])));
const suites: CardTests[] = testFiles.map((f) => JSON.parse(readFileSync(f, "utf8")));
const suiteById = new Map(suites.map((s) => [s.card, s]));
const hash = (text: string) => createHash("sha256").update(text).digest("hex").slice(0, 16);

// ---------------------------------------------------------------- gate 4: every card is scripted or manual

describe("the compiler's cards", () => {
  it("every printed card has a script or a manual record, never both", () => {
    const neither = printed.filter((p) => !scripts.has(p.oracleId) && !manualById.has(p.oracleId)).map((p) => p.name);
    const both = printed.filter((p) => scripts.has(p.oracleId) && manualById.has(p.oracleId)).map((p) => p.name);
    expect(neither).toEqual([]);
    expect(both).toEqual([]);
  });
  it("every script and test file belongs to a printed card", () => {
    const known = new Set(printed.map((p) => p.oracleId));
    expect([...scripts.keys()].filter((id) => !known.has(id))).toEqual([]);
    expect(suites.map((s) => s.card).filter((id) => !known.has(id) || !scripts.has(id))).toEqual([]);
  });
  it("every manual card names what it is missing", () => {
    expect(manual.filter((m) => !m.missing.length || !m.why).map((m) => m.name)).toEqual([]);
  });
  it("every script was written from the current oracle text", () => {
    const stale = printed
      .filter((p) => scripts.has(p.oracleId))
      .filter((p) => (scripts.get(p.oracleId)!.raw as CardScript).oracleHash !== hash(oracleSource(p)))
      .map((p) => p.name);
    expect(stale).toEqual([]);
  });
});

// ---------------------------------------------------------------- gate 2: schema

describe("every script passes the schema check", () => {
  for (const p of printed.filter((x) => scripts.has(x.oracleId))) {
    it(p.name, () => {
      const s = scripts.get(p.oracleId)!;
      const v = validateScript(s.raw, { name: p.name, faces: p.faces.length });
      expect(v.ok ? "" : formatErrors(v.errors)).toBe("");
      expect(s.file.endsWith(`${p.oracleId.slice(0, 2)}/${p.oracleId}.json`)).toBe(true);
    });
  }
});

// ---------------------------------------------------------------- gate 1: each card's tests

describe("every scripted card passes its tests", () => {
  for (const p of printed.filter((x) => scripts.has(x.oracleId))) {
    it(p.name, () => {
      const r = checkCard(pool, p, scripts.get(p.oracleId)!.raw, suiteById.get(p.oracleId), undefined);
      expect(r.problems.join("\n")).toBe("");
      expect(r.status).toBe("automated");
    });
  }
});

// ---------------------------------------------------------------- gate 3: coverage

/** Blocks and keywords a script uses. Cost parts count as their block; keywords count what they expand to. */
function usage(script: CardScript): { blocks: Set<string>; keywords: Set<string> } {
  const blocks = new Set<string>();
  const keywords = new Set<string>();
  const steps = (list: Json | undefined) => {
    for (const st of (Array.isArray(list) ? list : []) as any[]) {
      if (!st || typeof st !== "object") continue;
      if ("if" in st) {
        blocks.add("if");
        steps(st.then);
        steps(st.else);
        continue;
      }
      const [k] = Object.keys(st);
      blocks.add(k);
      const a = st[k];
      if (a && typeof a === "object") {
        for (const f of ["do", "then", "else"]) steps(a[f]);
        if (k === "addReplacement") withSteps(a.with);
        // a keyword granted by a resolved continuous effect counts too (Odric's skulk)
        if (k === "continuous") for (const g of [a.do?.gainAbility ?? []].flat() as any[]) if (typeof g?.keyword === "string") keywords.add(g.keyword);
      }
    }
  };
  // a replacement's `with`: a list of steps or an object of replace steps
  const withSteps = (w: Json | undefined) => {
    if (Array.isArray(w)) steps(w);
    else if (w && typeof w === "object") steps(Object.entries(w).map(([k, x]) => ({ [k]: x })) as Json);
  };
  const cost = (c: Json | undefined) => {
    for (const p of (Array.isArray(c) ? c : [c]) as any[]) {
      if (typeof p === "string") {
        if (p === "tap" || p.includes("{T}")) blocks.add("tap");
        if (p === "untap" || p.includes("{Q}")) blocks.add("untap");
      } else if (p && typeof p === "object") {
        const [k] = Object.keys(p);
        blocks.add(k === "life" ? "payLife" : k === "tapCreatures" || k === "tapUntapped" ? "tap" : k);
      }
    }
  };
  // a token's own abilities count too (White Sun's Twilight's Mites have toxic 1)
  for (const f of [...script.faces, ...((script.tokens ?? []) as any[])]) {
    for (const a of (f.abilities ?? []) as any[]) {
      steps(a.effect);
      if (a.kind === "replacement") withSteps(a.with);
      cost(a.cost);
      cost(a.alternative);
      cost(a.additional);
      for (const m of a.modes?.options ?? []) steps(m.effect);
      if (a.kind === "mana") blocks.add("addMana");
      // a keyword granted by a static ability counts too (Whispersilk Cloak's shroud)
      if (a.kind === "static")
        for (const e of (a.effects ?? []) as any[])
          for (const g of [e?.continuous?.do?.gainAbility ?? []].flat() as any[]) if (typeof g?.keyword === "string") keywords.add(g.keyword);
      if (a.kind === "keyword" || (a.kind === undefined && typeof a.keyword === "string")) {
        keywords.add(a.keyword);
        steps(a.effect);
        cost(a.cost);
        if (a.keyword === "equip") blocks.add("attach");
        if (a.keyword === "umbraArmor") ["removeDamage", "destroy"].forEach((b) => blocks.add(b));
        if (a.keyword === "cycling") ["discard", ...(a.search ? ["search", "move", "shuffle"] : ["draw"])].forEach((b) => blocks.add(b));
      }
    }
  }
  return { blocks, keywords };
}

describe("the cards cover the language", () => {
  const used = new Set<string>();
  const kws = new Set<string>();
  for (const { raw } of scripts.values()) {
    const u = usage(raw as CardScript);
    u.blocks.forEach((b) => used.add(b));
    u.keywords.forEach((k) => kws.add(k));
  }
  it(`uses all ${CORE_BLOCKS.length} core blocks`, () => {
    expect(CORE_BLOCKS.filter((b) => !used.has(b))).toEqual([]);
  });
  it(`uses all ${KEYWORD_NAMES.length} keywords`, () => {
    expect(KEYWORD_NAMES.length).toBe(122); // the 30 of v1 plus shroud (0.8.0), myriad (0.11.0), classLevel, station and improvise (0.12.0), split second, evoke and warp (0.13.0), ascend, landwalk and beginOnBattlefield (0.14.0), changeling, fear, intimidate, shadow, skulk, infect, wither, toxic, annihilator, exalted, undying, persist and escape (0.15.0), gift, offspring and delve (0.16.0), firebending, dredge, umbraArmor, hideaway, reconfigure, multikicker, rebound and suspend (0.18.0), eternalize (0.20.0), extort, modular, decayed, mobilize, cumulativeUpkeep, echo, riot, dash, blitz, escalate and strive (0.21.0), morph, foretell and exert (0.23.0), evolve, dethrone and afflict (0.24.0), aftermath, bargain, miracle and impending (0.25.0), mayhem, boast, encore and compleated (0.26.0), startYourEngines and toSolve (0.28.0), fuse and harmonize (0.29.0), splice, soulbond and bestow (0.30.0), buyback, entwine, ninjutsu, exploit and plot (0.33.0), madness, melee and paradigm (0.34.0), disturb, freerunning, sneak, entersPrepared, monstrosity, saddle, levelUp, embalm, training, mentor, devour, sunburst and squad (0.35.0), disguise, devoid and renown (0.37.0)
    // engine 0.35.0: saddle and embalm have no card in the top 5000 that scripts yet (The Gitrog and Vizier of Many
    // Faces need more); blocks-0350.test.ts covers them
    const noCardYet = ["saddle", "embalm", "disguise", "renown"];
    expect(KEYWORD_NAMES.filter((k) => !kws.has(k) && !noCardYet.includes(k))).toEqual([]);
  });
  it("uses only blocks the language has", () => {
    // cost parts that share the shape of a block: tapCreatures, and returnToHand / putCounters (engine 0.19.0), untapTapped (engine 0.22.0), exert (engine 0.23.0)
    expect([...used].filter((b) => !BLOCK_BY_NAME[b] && !["tapCreatures", "returnToHand", "putCounters", "untapTapped", "exert", "energy", "waterbend"].includes(b))).toEqual([]);
  });
});

// ---------------------------------------------------------------- gate 2: bad scripts are refused

describe("bad scripts are refused with clear errors", () => {
  const base = () => ({
    schema: "dg-card/1",
    oracleId: "00000000-0000-0000-0000-000000000000",
    name: "Test Card",
    faces: [{ abilities: [{ kind: "spell", targets: [{ id: "t", select: { kind: "player" } }], effect: [{ draw: { amount: 2, player: "$t" } }] }] }],
  });
  const errors = (raw: unknown, faces = 1) => {
    const v = validateScript(raw, { name: "Test Card", faces });
    return v.ok ? "" : formatErrors(v.errors);
  };
  const withEffect = (effect: unknown) => {
    const s: any = base();
    s.faces[0].abilities[0].effect = effect;
    return s;
  };

  it("accepts the base script", () => expect(errors(base())).toBe(""));
  it("not an object", () => expect(errors("draw two")).not.toBe(""));
  it("missing language version", () => {
    const s: any = base();
    delete s.schema;
    expect(errors(s)).toMatch(/^schema: .*dg-card\/1/);
  });
  it("a newer language version", () => expect(errors({ ...base(), schema: "dg-card/9" })).toMatch(/schema: this engine runs dg-card\/1, not "dg-card\/9"/));
  it("wrong card name", () => expect(errors({ ...base(), name: "Other Card" })).toMatch(/^name: /m));
  it("wrong face count", () => expect(errors(base(), 2)).toMatch(/faces/));
  it("unknown block", () => expect(errors(withEffect([{ explode: 3 }]))).toMatch(/faces\[0\]\.abilities\[0\]\.effect\[0\]\.explode: "explode" is not a dg-card\/1 block/));
  it("unknown field in a block", () => expect(errors(withEffect([{ draw: { amount: 1, cards: 2 } }]))).toMatch(/effect\[0\]\.draw\.cards: unknown field "cards"/));
  it("missing required field", () => expect(errors(withEffect([{ addMana: { player: "you" } }]))).toMatch(/effect\[0\]\.addMana: addMana needs "mana"/));
  it("unbound variable", () => expect(errors(withEffect([{ draw: { amount: 1, player: "$nobody" } }]))).toMatch(/effect\[0\]\.draw\.player: .*\$nobody/));
  it("unknown keyword", () => {
    const s: any = base();
    s.faces[0].abilities.push({ kind: "keyword", keyword: "flamboyance" });
    expect(errors(s)).toMatch(/abilities\[1\]\.keyword: "flamboyance" is not a dg-card\/1 keyword/);
  });
  it("continuous effect in the wrong layer", () => {
    const s: any = base();
    s.faces[0].abilities.push({ kind: "static", effects: [{ continuous: { layer: "1", affects: { type: "creature" }, do: { gainAbility: { keyword: "flying" } } } }] });
    expect(errors(s)).toMatch(/not layer 1 \(613\.1\)/);
  });
  it("reports every error, each with its path", () => {
    const out = errors({ ...withEffect([{ explode: 1 }, { draw: { amount: 1, player: "$nobody" } }]), schema: "dg-card/9" });
    expect(out.split("\n").length).toBeGreaterThanOrEqual(3);
  });
});
