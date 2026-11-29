// The card compiler's data (rules engine PR 6). Pure: callers read the files and pass the parsed JSON in.
//
//   engine-cards/printed.json   printed faces of every card the compiler has taken on (from card_faces)
//   engine-cards/queue.json     the compile order: most played first (EDHREC rank when it was exported)
//   engine-cards/manual.json    cards the compiler gave up on, with the blocks they need
//   engine-cards/<xx>/<id>.json         a card's script (dg-card/1)
//   engine-cards/<xx>/<id>.test.json    its tests, written by the tester pass from the rules text alone

import { face } from "../cards";
import { validateScript, type ScriptError } from "../lang/validate";
import { cardPool, type CardPool } from "../lang/scenario";
import { tokenDef, TREASURE } from "../lang/tokens";
import * as TC from "../test-cards";
import type { CardDef, Color, Layout } from "../types";

export type PrintedFace = {
  name: string;
  manaCost: string | null;
  typeLine: string;
  oracleText: string;
  power?: string;
  toughness?: string;
  loyalty?: string;
  defense?: string;
  colors?: Color[];
};
export type Printed = { oracleId: string; name: string; layout: Layout; faces: PrintedFace[] };
export type QueueEntry = { rank: number; oracleId: string; name: string };
/** A card the compiler couldn't script. `missing` names what the language lacks, in the words of MISSING_BLOCKS. */
export type ManualRecord = { oracleId: string; name: string; missing: string[]; attempts: number; why: string };

/** The text a script was written from: every face's rules text, joined like cards.oracle_text. */
export function oracleSource(p: Printed): string {
  return p.faces.map((f) => f.oracleText).join("\n//\n");
}

/** The printed card as the engine sees it. */
export function defOf(p: Printed, script: CardDef["script"]): CardDef {
  return {
    oracleId: p.oracleId,
    layout: p.layout,
    faces: p.faces.map((f) =>
      face({ name: f.name, typeLine: f.typeLine, manaCost: f.manaCost, oracleText: f.oracleText, power: f.power ?? null, toughness: f.toughness ?? null, loyalty: f.loyalty ?? null, defense: f.defense ?? null, colors: f.colors }),
    ),
    script,
  };
}

// Plain cards the tests use around the scripted ones (no abilities). The tester pass may name any of these.
const plain = (name: string, typeLine: string, manaCost: string | null, pt?: string): CardDef => ({
  oracleId: `test-${name}`,
  layout: "normal",
  faces: [face({ name, typeLine, manaCost, power: pt?.split("/")[0] ?? null, toughness: pt?.split("/")[1] ?? null })],
  script: null,
});
export const FILLER: CardDef[] = [
  TC.PLAINS, TC.ISLAND, TC.SWAMP, TC.MOUNTAIN, TC.FOREST, TC.BEARS, TC.SAVANNAH_LIONS, TC.HILL_GIANT, TC.ORNITHOPTER, TC.COLOSSUS, TC.QUICK_SPELL,
  TC.SLOW_SPELL, TC.DRAKE, TC.SPIDER, TC.RUNNER, TC.LEGEND,
  plain("Blue Drake", "Creature — Drake", "{1}{U}", "1/1"),
  plain("Dusk Imp", "Creature — Imp", "{2}{B}", "2/1"),
  plain("Trinket", "Artifact", "{1}"),
  plain("Charm Bauble", "Enchantment", "{1}"),
  plain("Ruby Golem", "Artifact Creature — Golem", "{3}", "3/3"),
  plain("Elvish Scout", "Creature — Elf Scout", "{G}", "1/1"),
  plain("Goblin Raider", "Creature — Goblin Warrior", "{1}{R}", "2/2"),
  plain("Zombie Thrall", "Creature — Zombie", "{1}{B}", "2/2"),
  plain("Human Squire", "Creature — Human Soldier", "{W}", "1/1"),
  plain("Ancient Dragon", "Legendary Creature — Dragon", "{4}{R}{R}", "6/6"),
  tokenDef(TREASURE),
];

/** Names of the plain cards, for the tester's brief. */
export const FILLER_NAMES = FILLER.map((d) => d.faces[0].name);

export type Pool = { defs: CardDef[]; pool: CardPool; invalid: Map<string, ScriptError[]> };

/** Every printed card with its script (if valid), plus the plain cards: what card tests can name. */
export function buildPool(printed: Printed[], scripts: Map<string, unknown>): Pool {
  const invalid = new Map<string, ScriptError[]>();
  const defs = printed.map((p) => {
    const raw = scripts.get(p.oracleId);
    if (raw === undefined) return defOf(p, null);
    const v = validateScript(raw, { name: p.name, faces: p.faces.length });
    if (!v.ok) invalid.set(p.oracleId, v.errors);
    return defOf(p, v.ok ? v.script : null);
  });
  return { defs, pool: cardPool([...FILLER, ...defs]), invalid };
}
