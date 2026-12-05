// PR 4b gates: replacement and prevention effects (614, 615, 616).
//   1. the worked examples of rules 614-616 pass (each test names its rule; the count is printed at the end);
//   2. two replacements on one event, the affected player choosing the order: both orders give the right result.
// Each example is a scenario (lang/scenario.ts) on a small table. The cards are the hand-written ones in
// engine-cards/ plus a few test cards below, shaped like the cards the rules quote.

import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { afterAll, describe, expect, it } from "vitest";
import { face } from "./cards";
import { cardPool, runScenario, type Scenario } from "./lang/scenario";
import { tokenDef, TREASURE } from "./lang/tokens";
import { formatErrors, validateScript } from "./lang/validate";
import * as TC from "./test-cards";
import { scripted } from "./test-cards";
import type { CardDef, Layout } from "./types";

// ---------------------------------------------------------------- the hand-written cards

const ROOT = join(__dirname, "../../../engine-cards");
type Printed = { oracleId: string; name: string; layout: Layout; faces: { name: string; manaCost: string | null; typeLine: string; oracleText: string; power?: string; toughness?: string; loyalty?: string }[] };
const printed: Printed[] = JSON.parse(readFileSync(join(ROOT, "printed.json"), "utf8"));
const scripts = new Map<string, unknown>();
for (const d of readdirSync(ROOT, { withFileTypes: true }).filter((x) => x.isDirectory()))
  for (const f of readdirSync(join(ROOT, d.name)).filter((x) => x.endsWith(".json") && !x.endsWith(".test.json"))) {
    const raw = JSON.parse(readFileSync(join(ROOT, d.name, f), "utf8"));
    scripts.set(raw.oracleId, raw);
  }
const realCards: CardDef[] = printed.map((p) => {
  const v = validateScript(scripts.get(p.oracleId), { name: p.name, faces: p.faces.length });
  return {
    oracleId: p.oracleId,
    layout: p.layout,
    faces: p.faces.map((f) => face({ name: f.name, typeLine: f.typeLine, manaCost: f.manaCost, oracleText: f.oracleText, power: f.power ?? null, toughness: f.toughness ?? null, loyalty: f.loyalty ?? null })),
    script: v.ok ? v.script : null,
  };
});

// ---------------------------------------------------------------- test cards shaped like the rules' examples

const rep = (replaces: Record<string, unknown>, w: unknown, extra: Record<string, unknown> = {}) => ({ kind: "replacement", replaces, with: w, ...extra });
const spell = (effect: unknown[], targets?: unknown[]) => ({ kind: "spell", effect, ...(targets ? { targets } : {}) });
const TEST_CARDS: CardDef[] = [
  /** 614.12's example (Orb of Dreams): "Permanents enter tapped." */
  scripted("Test Orb", "Artifact", "{1}", [rep({ event: "enters", object: { kind: "permanent" } }, { enterTapped: true })]),
  /** 616.1e's shape: "If this creature would die, put it on the bottom of its owner's library instead." */
  scripted("Homeward Beast", "Creature — Beast", "{1}{G}", [rep({ event: "dies", object: "self" }, { moveTo: { to: "library", position: "bottom" } })], "2/2"),
  /** 614.15: a self-replacement effect. "If this would be put into a graveyard, return it to its owner's hand instead." */
  scripted("Boomerang Wisp", "Creature — Spirit", "{1}{U}", [rep({ event: "zoneChange", to: "graveyard", object: "self" }, { moveTo: "hand" }, { self: true })], "1/1"),
  /** 615.7: "Prevent the next 3 damage that would be dealt to target player this turn." */
  scripted("Test Shield", "Instant", "{W}", [spell([{ addReplacement: { replaces: { event: "damage", to: "$t" }, with: { prevent: "all" }, shield: 3 } }], [{ id: "t", select: { kind: "player" } }])]),
  /** 615.5: "Prevent the next 3 damage that would be dealt to you this turn. You gain life equal to the damage prevented this way." */
  scripted("Healing Ward", "Instant", "{W}", [spell([{ addReplacement: { replaces: { event: "damage", to: "you" }, with: [{ prevent: "all" }, { gainLife: "$prevented" }], shield: 3 } }])]),
  /** 616.2's chain, first link: "If you would gain life, draw that many cards instead." */
  scripted("Life to Lore", "Enchantment", "{1}", [rep({ event: "lifeChange", player: "you", as: { amount: "n" } }, { instead: [{ draw: "$n" }] })]),
  /** 616.2's chain, second link: "If you would draw a card, return a card from your graveyard to your hand instead." */
  scripted("Grave Memory", "Enchantment", "{1}", [rep({ event: "draw", player: "you" }, { instead: [{ move: { select: { zone: "graveyard", owner: "you" }, to: "hand" } }] }, { if: { exists: { zone: "graveyard", owner: "you" } } })]),
  /** "You gain 1 life." */
  scripted("Small Mercy", "Instant", "{W}", [spell([{ gainLife: 1 }])]),
  /** "Whenever a creature dies, draw a card." */
  scripted("Death Scribe", "Artifact", "{1}", [{ kind: "triggered", when: { event: "dies" }, effect: [{ draw: 1 }] }]),
];

const FILLER: CardDef[] = [TC.PLAINS, TC.ISLAND, TC.SWAMP, TC.MOUNTAIN, TC.FOREST, TC.BEARS, TC.SAVANNAH_LIONS, TC.HILL_GIANT, tokenDef(TREASURE)];
const pool = cardPool([...FILLER, ...realCards, ...TEST_CARDS]);

it("the test cards pass the schema check", () => {
  for (const c of TEST_CARDS) {
    const v = validateScript({ ...(c.script as object), oracleId: "00000000-0000-0000-0000-000000000000" }, { name: c.faces[0].name, faces: 1 });
    expect(v.ok ? "" : formatErrors(v.errors), c.faces[0].name).toBe("");
  }
});

// ---------------------------------------------------------------- running the examples

const passed: string[] = [];
function example(rule: string, name: string, sc: Omit<Scenario, "name">) {
  it(`${rule}: ${name}`, () => {
    const r = runScenario(pool, { name, ...sc });
    expect(r.failures.join("\n")).toBe("");
    passed.push(rule);
  });
}
afterAll(() => {
  console.log(`rules 614-616 worked examples passed: ${passed.length} (${[...new Set(passed)].join(", ")})`);
});

const M = (n: number, land = "Mountain") => Array(n).fill(land);
const toCombatEnd = [{ passTo: { seat: 0, step: "declareAttackers", decision: "declareAttackers" } }, { attack: { "Grizzly Bears": "player:1" } }];

describe("614: replacement effects", () => {
  example("614.1a", "\"instead\": Rest in Peace exiles a dying creature, so it never dies (614.6)", {
    setup: { seats: [{ hand: ["Stoke the Flames"], battlefield: ["Rest in Peace", "Death Scribe", ...M(4)] }, { battlefield: ["Grizzly Bears"] }] },
    do: [{ cast: "Stoke the Flames" }, { targets: ["Grizzly Bears"] }, { resolve: true }],
    expect: [{ zone: "exile", has: ["Grizzly Bears"] }, { handSize: 0, seat: 0 }, { stack: 0 }],
  });
  example("614.1c", "\"enters tapped\": Door to Nothingness", {
    setup: { seats: [{ hand: ["Door to Nothingness"], battlefield: M(5, "Plains") }, {}] },
    do: [{ cast: "Door to Nothingness" }, { resolve: true }],
    expect: [{ tapped: "Door to Nothingness" }],
  });
  example("614.1c", "\"enters with counters\": Kalonian Hydra", {
    setup: { seats: [{ hand: ["Kalonian Hydra"], battlefield: M(5, "Forest") }, {}] },
    do: [{ cast: "Kalonian Hydra" }, { resolve: true }],
    expect: [{ counters: "Kalonian Hydra", kind: "+1/+1", is: 4 }],
  });
  example("614.4", "a replacement effect must exist before the event: Fog after combat damage changes nothing", {
    setup: { seats: [{ battlefield: ["Grizzly Bears"] }, { hand: ["Fog"], battlefield: ["Forest"] }] },
    do: [...toCombatEnd, { passTo: { seat: 0, step: "end" } }, { pass: true }, { cast: "Fog", seat: 1 }, { resolve: true }],
    expect: [{ life: 38, seat: 1 }, { noEvent: "prevented" }],
  });
  example("614.5", "a replacement applies once to an event: one Furnace of Rath turns 4 damage into 8, not 16", {
    setup: { seats: [{ hand: ["Stoke the Flames"], battlefield: ["Furnace of Rath", ...M(4)] }, {}] },
    do: [{ cast: "Stoke the Flames" }, { targets: ["player:1"] }, { resolve: true }],
    expect: [{ life: 32, seat: 1 }, { event: "replaced", times: 1 }],
  });
  example("614.5", "two copies each apply once, with no question: two Furnaces make 16", {
    setup: { seats: [{ hand: ["Stoke the Flames"], battlefield: ["Furnace of Rath", "Furnace of Rath", ...M(4)] }, {}] },
    do: [{ cast: "Stoke the Flames" }, { targets: ["player:1"] }, { resolve: true }],
    expect: [{ life: 24, seat: 1 }, { event: "replaced", times: 2 }],
  });
  example("614.7", "a replaced event that doesn't happen can't be replaced again: Fog first, Furnace finds nothing", {
    setup: { seats: [{ battlefield: ["Grizzly Bears", "Furnace of Rath"] }, { hand: ["Fog"], battlefield: ["Forest"] }] },
    do: [{ passTo: { seat: 0, step: "declareAttackers", decision: "declareAttackers" } }, { attack: { "Grizzly Bears": "player:1" } }, { passTo: { seat: 0, step: "declareAttackers" } }, { pass: true }, { cast: "Fog", seat: 1 }, { resolve: true }, { passTo: { decision: "orderReplacements" } }, { check: [{ decision: "orderReplacements", seat: 1 }] }, { replacement: "Fog" }, { passTo: { seat: 0, step: "end" } }],
    expect: [{ life: 40, seat: 1 }],
  });
  example("614.8", "regeneration replaces destruction: Drudge Skeletons survives Supreme Verdict, tapped", {
    setup: { seats: [{ hand: ["Supreme Verdict"], battlefield: ["Drudge Skeletons", "Swamp", ...M(2, "Plains"), ...M(2, "Island")] }, { battlefield: ["Grizzly Bears"] }] },
    do: [{ activate: "Drudge Skeletons" }, { resolve: true }, { cast: "Supreme Verdict" }, { resolve: true }],
    expect: [{ zone: "battlefield", seat: 0, has: ["Drudge Skeletons"] }, { tapped: "Drudge Skeletons" }, { zone: "graveyard", seat: 1, has: ["Grizzly Bears"] }],
  });
  example("701.19c", "can't be regenerated: Wrath of God ignores Drudge Skeletons' shield", {
    setup: { seats: [{ hand: ["Wrath of God"], battlefield: ["Drudge Skeletons", "Swamp", ...M(4, "Plains")] }, {}] },
    do: [{ activate: "Drudge Skeletons" }, { resolve: true }, { cast: "Wrath of God" }, { resolve: true }],
    expect: [{ zone: "graveyard", seat: 0, has: ["Drudge Skeletons", "Wrath of God"] }, { event: "regenerated", times: 0 }],
  });
  example("614.8", "a regeneration shield is used once", {
    setup: { seats: [{ hand: ["Wrath of God", "Stoke the Flames"], battlefield: ["Drudge Skeletons", "Swamp", ...M(4, "Plains"), ...M(4)] }, {}] },
    do: [{ activate: "Drudge Skeletons" }, { resolve: true }, { cast: "Stoke the Flames" }, { targets: ["Drudge Skeletons"] }, { resolve: true }, { cast: "Wrath of God" }, { resolve: true }],
    expect: [{ zone: "graveyard", seat: 0, has: ["Drudge Skeletons"] }, { event: "regenerated", times: 1 }],
  });
  example("614.11", "a draw replacement applies even with an empty library: Laboratory Maniac wins", {
    setup: { seats: [{ hand: ["Consider"], battlefield: ["Laboratory Maniac", "Island"], library: [] }, {}] },
    do: [{ cast: "Consider" }, { resolve: true }],
    expect: [{ winner: 0 }],
  });
  example("614.12", "an entering permanent's own replacements count; others' only from the battlefield: Test Orb enters untapped", {
    setup: { seats: [{ hand: ["Test Orb", "Grizzly Bears"], battlefield: ["Forest", "Forest", "Forest"] }, {}] },
    do: [{ cast: "Test Orb" }, { resolve: true }, { check: [{ tapped: "Test Orb", is: false }] }, { cast: "Grizzly Bears" }, { resolve: true }],
    expect: [{ tapped: "Grizzly Bears" }],
  });
  example("614.12", "the counters an entering permanent gets from Doubling Season", {
    setup: { seats: [{ hand: ["Kalonian Hydra"], battlefield: ["Doubling Season", ...M(5, "Forest")] }, {}] },
    do: [{ cast: "Kalonian Hydra" }, { resolve: true }],
    expect: [{ counters: "Kalonian Hydra", kind: "+1/+1", is: 8 }],
  });
  example("614.15", "a self-replacement effect applies first, and Rest in Peace then has nothing to replace (616.1a)", {
    setup: { seats: [{ hand: ["Stoke the Flames"], battlefield: ["Rest in Peace", ...M(4)] }, { battlefield: ["Boomerang Wisp"] }] },
    do: [{ cast: "Stoke the Flames" }, { targets: ["Boomerang Wisp"] }, { resolve: true }],
    expect: [{ zone: "hand", seat: 1, has: ["Boomerang Wisp"] }, { decision: "priority" }],
  });
  example("614.16", "counters a replacement adds are still counters being put (Hardened Scales on Travel Preparations)", {
    setup: { seats: [{ hand: ["Travel Preparations"], battlefield: ["Hardened Scales", "Forest", "Forest", "Grizzly Bears"] }, {}] },
    do: [{ cast: "Travel Preparations" }, { targets: ["Grizzly Bears"] }, { resolve: true }],
    expect: [{ counters: "Grizzly Bears", kind: "+1/+1", is: 2 }, { chars: "Grizzly Bears", power: 4, toughness: 4 }],
  });
});

describe("615: prevention effects", () => {
  example("615.1a", "Fog prevents all combat damage this turn", {
    setup: { seats: [{ battlefield: ["Grizzly Bears"] }, { hand: ["Fog"], battlefield: ["Forest"] }] },
    do: [...toCombatEnd, { passTo: { seat: 0, step: "declareAttackers" } }, { pass: true }, { cast: "Fog", seat: 1 }, { resolve: true }, { passTo: { seat: 0, step: "end" } }],
    expect: [{ life: 40, seat: 1 }, { event: "prevented", times: 1 }],
  });
  example("615.3", "a prevention effect from a spell lasts until the end of the turn", {
    setup: { seats: [{ hand: ["Fog"], battlefield: ["Forest", "Grizzly Bears"] }, {}] },
    do: [{ cast: "Fog" }, { resolve: true }, { passTo: { seat: 1, step: "main1" } }, { passTo: { seat: 0, step: "declareAttackers", decision: "declareAttackers" } }, { attack: { "Grizzly Bears": "player:1" } }, { passTo: { seat: 0, step: "end" } }],
    expect: [{ life: 38, seat: 1 }],
  });
  example("615.5", "a prevention effect with an extra effect: 3 of 4 damage prevented, 3 life gained (40 - 1 + 3)", {
    setup: { seats: [{ hand: ["Stoke the Flames"], battlefield: M(4) }, { hand: ["Healing Ward"], battlefield: ["Plains"] }] },
    do: [{ cast: "Stoke the Flames" }, { targets: ["player:1"] }, { pass: true }, { cast: "Healing Ward", seat: 1 }, { resolve: true }, { resolve: true }],
    expect: [{ life: 42, seat: 1 }, { event: "prevented", times: 1 }],
  });
  example("615.7", "a shield prevents the next 3 damage, spread over several events", {
    setup: { seats: [{ hand: ["Burst Lightning", "Burst Lightning"], battlefield: M(2) }, { hand: ["Test Shield"], battlefield: ["Plains"] }] },
    do: [{ pass: true }, { cast: "Test Shield", seat: 1 }, { targets: ["player:1"] }, { resolve: true }, { cast: "Burst Lightning" }, { yes: false }, { targets: ["player:1"] }, { resolve: true }, { check: [{ life: 40, seat: 1 }] }, { cast: "Burst Lightning" }, { yes: false }, { targets: ["player:1"] }, { resolve: true }],
    expect: [{ life: 39, seat: 1 }, { event: "prevented", times: 2 }],
  });
});

describe("616: interaction of replacement and prevention effects", () => {
  // The affected player (the one being dealt damage) chooses: 615.7's shield and Furnace of Rath.
  const shieldAndFurnace = { seats: [{ hand: ["Stoke the Flames"], battlefield: ["Furnace of Rath", ...M(4)] }, { hand: ["Test Shield"], battlefield: ["Plains"] }] };
  const shieldThenStoke = [{ pass: true }, { cast: "Test Shield", seat: 1 }, { targets: ["player:1"] }, { resolve: true }, { cast: "Stoke the Flames" }, { targets: ["player:1"] }, { resolve: true }];
  example("616.1", "the affected player is asked, not the controller of the effects or the source", {
    setup: shieldAndFurnace,
    do: shieldThenStoke,
    expect: [{ decision: "orderReplacements", seat: 1 }],
  });
  example("616.1", "prevent first: 4 damage, 3 prevented, the 1 left doubled = 2", {
    setup: shieldAndFurnace,
    do: [...shieldThenStoke, { replacement: "Test Shield" }],
    expect: [{ life: 38, seat: 1 }],
  });
  example("616.1", "double first: 8 damage, 3 prevented = 5", {
    setup: shieldAndFurnace,
    do: [...shieldThenStoke, { replacement: "Furnace of Rath" }],
    expect: [{ life: 35, seat: 1 }],
  });
  example("616.1e", "Rest in Peace or the creature's own shuffle: its controller picks; choosing exile", {
    setup: { seats: [{ hand: ["Stoke the Flames"], battlefield: ["Rest in Peace", ...M(4)] }, { battlefield: ["Homeward Beast"] }] },
    do: [{ cast: "Stoke the Flames" }, { targets: ["Homeward Beast"] }, { resolve: true }, { check: [{ decision: "orderReplacements", seat: 1 }] }, { replacement: "Rest in Peace" }],
    expect: [{ zone: "exile", has: ["Homeward Beast"] }],
  });
  example("616.1f", "choosing the shuffle: Rest in Peace no longer applies, the card goes to the library", {
    setup: { seats: [{ hand: ["Stoke the Flames"], battlefield: ["Rest in Peace", ...M(4)] }, { battlefield: ["Homeward Beast"] }] },
    do: [{ cast: "Stoke the Flames" }, { targets: ["Homeward Beast"] }, { resolve: true }, { replacement: "Homeward Beast" }],
    expect: [{ zone: "library", seat: 1, has: ["Homeward Beast"] }, { zone: "exile", lacks: ["Homeward Beast"] }],
  });
  example("616.1", "Doubling Season and a tokens-enter-tapped effect: twice the tokens, each tapped", {
    setup: { seats: [{ battlefield: ["Doubling Season", "Test Orb", "Elder Gargaroth"] }, {}] },
    do: [{ passTo: { seat: 0, step: "declareAttackers", decision: "declareAttackers" } }, { attack: { "Elder Gargaroth": "player:1" } }, { modes: [0] }, { resolve: true }],
    expect: [{ zone: "battlefield", seat: 0, count: 5 }, { tapped: "Beast" }],
  });
  example("616.2", "a replacement's new event can be replaced: gain life → draw → return a card from the graveyard", {
    setup: { seats: [{ hand: ["Small Mercy"], battlefield: ["Life to Lore", "Grave Memory", "Plains"], graveyard: ["Hill Giant"], library: ["Island", "Island"] }, {}] },
    do: [{ cast: "Small Mercy" }, { resolve: true }],
    expect: [{ life: 40, seat: 0 }, { zone: "hand", seat: 0, has: ["Hill Giant"] }, { librarySize: 2, seat: 0 }],
  });
});

// ---------------------------------------------------------------- gate 2: two replacements, both orders

describe("gate: Doubling Season and Hardened Scales on Kalonian Hydra's counters, both orders", () => {
  const setup = { seats: [{ hand: ["Kalonian Hydra"], battlefield: ["Doubling Season", "Hardened Scales", ...M(5, "Forest")] }, {}] };
  example("616.1", "the controller is asked which applies first", {
    setup,
    do: [{ cast: "Kalonian Hydra" }, { resolve: true }],
    expect: [{ decision: "orderReplacements", seat: 0 }],
  });
  example("616.1", "Hardened Scales first: (4 + 1) × 2 = 10", {
    setup,
    do: [{ cast: "Kalonian Hydra" }, { resolve: true }, { replacement: "Hardened Scales" }],
    expect: [{ counters: "Kalonian Hydra", kind: "+1/+1", is: 10 }],
  });
  example("616.1", "Doubling Season first: 4 × 2 + 1 = 9", {
    setup,
    do: [{ cast: "Kalonian Hydra" }, { resolve: true }, { replacement: "Doubling Season" }],
    expect: [{ counters: "Kalonian Hydra", kind: "+1/+1", is: 9 }],
  });
});
