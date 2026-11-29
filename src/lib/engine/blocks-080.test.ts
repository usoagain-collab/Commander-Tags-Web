// Engine 0.8.0 blocks: tap and combat restrictions (502.3, 508.1c, 509.1b), "can't be blocked", no maximum
// hand size (402.2), shroud (702.18), Phyrexian mana (107.4f) and "choose a creature type" (205.3m, 607.2d).
// Each test uses small test cards, so it checks the block itself rather than a printed card.

import { describe, expect, it } from "vitest";
import { cardPool, runScenario, type Scenario } from "./lang/scenario";
import { formatErrors, validateScript } from "./lang/validate";
import { parseCost, phyrexianCount, withPhyrexianLife } from "./mana";
import * as TC from "./test-cards";
import { scripted } from "./test-cards";
import type { CardDef } from "./types";

const stat = (ruleEffect: Record<string, unknown>) => ({ kind: "static", effects: [{ ruleEffect }] });
const CHOOSE = { kind: "replacement", self: true, replaces: { event: "enters", object: "self" }, with: [{ choose: { creatureType: true, as: "t" } }] };

const TEST_CARDS: CardDef[] = [
  scripted("Rusty Gear", "Artifact", "{1}", [stat({ doesntUntap: "self" }), { kind: "mana", cost: "tap", add: "{C}" }]),
  scripted("Timid Squire", "Creature — Human", "{W}", [stat({ cantAttack: "self" })], "2/2"),
  scripted("Lazy Guard", "Creature — Human", "{W}", [stat({ cantBlock: "self" })], "2/2"),
  scripted("Frozen Knight", "Creature — Human", "{W}", [stat({ cantAttackOrBlock: "self" })], "2/2"),
  // "Creatures your opponents control with power 2 or less can't block creatures you control."
  scripted("Fearsome Banner", "Enchantment", "{1}", [
    stat({ cantBlock: { select: { type: "creature", controller: "opponent", power: { "<=": 2 } } }, blocking: { select: { type: "creature", controller: "you" } } }),
  ]),
  scripted("Sneak Path", "Sorcery", "{U}", [
    { kind: "spell", targets: [{ id: "t", select: { type: "creature" } }], effect: [{ ruleEffect: { cantBeBlocked: "$t", duration: "endOfTurn" } }] },
  ]),
  scripted("Big Library", "Artifact", "{1}", [stat({ noMaxHandSize: "you" })]),
  scripted("Veiled Bear", "Creature — Bear", "{1}{G}", [{ kind: "keyword", keyword: "shroud" }], "2/2"),
  scripted("Zap", "Instant", "{R}", [{ kind: "spell", targets: [{ id: "t", select: { type: "creature" } }], effect: [{ dealDamage: { amount: 1, to: "$t" } }] }]),
  scripted("Blood Thought", "Sorcery", "{U/P}{U/P}", [{ kind: "spell", effect: [{ draw: 1 }] }]),
  scripted("Tribal Flag", "Artifact", "{1}", [
    CHOOSE,
    { kind: "static", effects: [{ continuous: { affects: { select: { type: "creature", controller: "you", chosenType: true } }, do: { modifyPT: [1, 1] } } }] },
  ]),
];

const FILLER: CardDef[] = [TC.PLAINS, TC.ISLAND, TC.SWAMP, TC.MOUNTAIN, TC.FOREST, TC.BEARS, TC.SAVANNAH_LIONS, TC.HILL_GIANT];
const pool = cardPool([...FILLER, ...TEST_CARDS]);

function run(name: string, sc: Omit<Scenario, "name">) {
  it(name, () => {
    const r = runScenario(pool, { name, ...sc });
    expect(r.failures.join("\n")).toBe("");
  });
}

it("the test cards pass the schema check", () => {
  for (const c of TEST_CARDS) {
    const v = validateScript({ ...(c.script as object), oracleId: "00000000-0000-0000-0000-000000000000" }, { name: c.faces[0].name, faces: 1 });
    expect(v.ok ? "" : formatErrors(v.errors), c.faces[0].name).toBe("");
  }
});

it("the schema check refuses a misused rule change", () => {
  const bad = scripted("Bad Rule", "Enchantment", "{1}", [stat({ blocking: "self" }), stat({ noMaxHandSize: "everyone" })]);
  const v = validateScript({ ...(bad.script as object), oracleId: "00000000-0000-0000-0000-000000000000" }, { name: "Bad Rule", faces: 1 });
  expect(v.ok).toBe(false);
  const text = v.ok ? "" : formatErrors(v.errors);
  expect(text).toMatch(/blocking goes with cantBlock/);
  expect(text).toMatch(/noMaxHandSize is/);
});

describe("502.3: doesn't untap during its controller's untap step", () => {
  run("the Gear stays tapped, the Island untaps", {
    setup: { seats: [{ battlefield: [{ card: "Rusty Gear", tapped: true }, { card: "Island", tapped: true }] }, {}], active: 1 },
    do: [{ passTo: { seat: 0, step: "main1" } }],
    expect: [{ tapped: "Rusty Gear" }, { tapped: "Island", is: false }],
  });
});

describe("508.1c, 509.1b: can't attack, can't block", () => {
  run("a creature that can't attack isn't offered as an attacker", {
    setup: { seats: [{ battlefield: ["Timid Squire", "Grizzly Bears"] }, {}] },
    do: [{ passTo: { seat: 0, step: "declareAttackers", decision: "declareAttackers" } }],
    expect: [{ choices: ["Grizzly Bears"], notChoices: ["Timid Squire"] }],
  });
  run("a creature that can't block isn't offered as a blocker", {
    setup: { seats: [{ battlefield: ["Grizzly Bears"] }, { battlefield: ["Lazy Guard", "Savannah Lions"] }] },
    do: [{ passTo: { seat: 0, step: "declareAttackers", decision: "declareAttackers" } }, { attack: { "Grizzly Bears": "player:1" } }, { passTo: { seat: 0, step: "declareBlockers", decision: "declareBlockers" } }],
    expect: [{ choices: ["Savannah Lions"], notChoices: ["Lazy Guard"] }],
  });
  run("can't attack or block: neither", {
    setup: { seats: [{ battlefield: ["Frozen Knight", "Grizzly Bears"] }, { battlefield: ["Hill Giant"] }] },
    do: [
      { passTo: { seat: 0, step: "declareAttackers", decision: "declareAttackers" } },
      { check: [{ choices: ["Grizzly Bears"], notChoices: ["Frozen Knight"] }] },
      { attack: {} },
      { passTo: { seat: 1, step: "declareAttackers", decision: "declareAttackers" } },
      { attack: { "Hill Giant": "player:0" } },
      { passTo: { seat: 1, step: "declareBlockers", decision: "declareBlockers" } },
    ],
    expect: [{ choices: ["Grizzly Bears"], notChoices: ["Frozen Knight"] }],
  });
  run('"X can\'t block Y": small blockers can\'t block your creatures, a big one can', {
    setup: { seats: [{ battlefield: ["Fearsome Banner", "Grizzly Bears"] }, { battlefield: ["Savannah Lions", "Hill Giant"] }] },
    do: [{ passTo: { seat: 0, step: "declareAttackers", decision: "declareAttackers" } }, { attack: { "Grizzly Bears": "player:1" } }, { passTo: { seat: 0, step: "declareBlockers", decision: "declareBlockers" } }],
    expect: [{ choices: ["Hill Giant"], notChoices: ["Savannah Lions"] }],
  });
});

describe("can't be blocked, from a resolved spell (611.2c)", () => {
  run("the target can't be blocked this turn; another attacker can", {
    setup: { seats: [{ hand: ["Sneak Path"], battlefield: ["Island", "Grizzly Bears", "Savannah Lions"] }, { battlefield: ["Hill Giant"] }] },
    do: [
      { cast: "Sneak Path" },
      { targets: ["Grizzly Bears"] },
      { resolve: true },
      { passTo: { seat: 0, step: "declareAttackers", decision: "declareAttackers" } },
      { attack: { "Grizzly Bears": "player:1", "Savannah Lions": "player:1" } },
      { passTo: { seat: 0, step: "declareBlockers", decision: "declareBlockers" } },
      { refused: { block: [["Hill Giant", "Grizzly Bears@0"]] } },
      { block: [["Hill Giant", "Savannah Lions@0"]] },
      { passTo: { seat: 0, step: "main2" } },
    ],
    expect: [{ life: [40, 38] }],
  });
  run("the effect ends at end of turn: next turn it can be blocked", {
    setup: { seats: [{ hand: ["Sneak Path"], battlefield: ["Island", "Grizzly Bears"] }, { battlefield: ["Hill Giant"] }] },
    do: [
      { cast: "Sneak Path" },
      { targets: ["Grizzly Bears"] },
      { resolve: true },
      { passTo: { seat: 1, step: "main1" } },
      { passTo: { seat: 0, step: "declareAttackers", decision: "declareAttackers" } },
      { attack: { "Grizzly Bears": "player:1" } },
      { passTo: { seat: 0, step: "declareBlockers", decision: "declareBlockers" } },
    ],
    expect: [{ choices: ["Hill Giant"] }],
  });
});

describe("402.2: no maximum hand size", () => {
  const nine = Array(9).fill("Grizzly Bears");
  run("you keep nine cards; the opponent discards to seven", {
    setup: { seats: [{ hand: nine, battlefield: ["Big Library"] }, { hand: nine }] },
    do: [{ passTo: { seat: 1, step: "main1" } }, { passTo: { seat: 0, step: "upkeep" } }],
    expect: [{ handSize: 9, seat: 0 }, { handSize: 7, seat: 1 }, { event: "discard", times: 3 }],
  });
});

describe("702.18a: shroud", () => {
  run("not even its controller's spells can target it", {
    setup: { seats: [{ hand: ["Zap"], battlefield: ["Mountain", "Veiled Bear", "Grizzly Bears"] }, {}] },
    do: [{ cast: "Zap", hold: true }],
    expect: [{ choices: ["Grizzly Bears"], notChoices: ["Veiled Bear"] }],
  });
});

describe("107.4f: Phyrexian mana", () => {
  it("parses as its color, and can be taken off the cost one symbol at a time", () => {
    expect(phyrexianCount("{1}{W/P}{W/P}")).toBe(2);
    expect(phyrexianCount("{G/U/P}{2}")).toBe(1);
    expect(withPhyrexianLife("{1}{W/P}{W/P}", 1)).toBe("{1}{W/P}");
    expect(parseCost("{U/P}").symbols.U).toBe(1);
    expect(parseCost("{G/U/P}").hybrid).toEqual([["G", "U"]]);
  });
  run("auto-pay uses mana when it can", {
    setup: { seats: [{ hand: ["Blood Thought"], battlefield: ["Island", "Island"] }, {}] },
    do: [{ cast: "Blood Thought" }, { resolve: true }],
    expect: [{ life: [40, 40] }, { tapped: "Island" }, { handSize: 1 }],
  });
  run("one Island: one symbol with mana, the other with 2 life", {
    setup: { seats: [{ hand: ["Blood Thought"], battlefield: ["Island"] }, {}] },
    do: [{ cast: "Blood Thought" }, { resolve: true }],
    expect: [{ life: [38, 40] }, { event: "lifeLoss" }],
  });
  run("no blue mana: both symbols with life", {
    setup: { seats: [{ hand: ["Blood Thought"] }, {}] },
    do: [{ cast: "Blood Thought" }, { resolve: true }],
    expect: [{ life: [36, 40] }],
  });
  run("the player can choose life over mana", {
    setup: { seats: [{ hand: ["Blood Thought"], battlefield: ["Island", "Island"] }, {}] },
    do: [{ cast: "Blood Thought", hold: true }, { pay: "auto", life: 2 }, { resolve: true }],
    expect: [{ life: [36, 40] }, { tapped: "Island", is: false }],
  });
  run("119.4: 3 life can't pay for two symbols, so with no mana the cast rolls back", {
    setup: { seats: [{ hand: ["Blood Thought"], life: 3 }, {}] },
    do: [{ cast: "Blood Thought" }],
    expect: [{ event: "castRolledBack" }, { life: [3, 40] }],
  });
});

describe("205.3m, 607.2d: choose a creature type", () => {
  run("chosen as it enters; creatures of that type get the bonus", {
    setup: { seats: [{ hand: ["Tribal Flag"], battlefield: ["Island", "Grizzly Bears", "Savannah Lions"] }, { battlefield: ["Grizzly Bears"] }] },
    do: [{ cast: "Tribal Flag" }, { resolve: true }, { check: [{ decision: "chooseCreatureType" }] }, { creatureType: "bear" }],
    expect: [
      { chars: "Grizzly Bears@0", power: 3, toughness: 3 },
      { chars: "Savannah Lions", power: 2 },
      { chars: "Grizzly Bears@1", power: 2 },
    ],
  });
  run("a word that isn't a creature type is refused", {
    setup: { seats: [{ hand: ["Tribal Flag"], battlefield: ["Island"] }, {}] },
    do: [{ cast: "Tribal Flag" }, { resolve: true }, { refused: { creatureType: "Banana" } }, { refused: { creatureType: "Artifact" } }, { creatureType: "Time Lord" }],
    expect: [{ zone: "battlefield", seat: 0, has: ["Tribal Flag"] }],
  });
  run("set up already chosen", {
    setup: { seats: [{ battlefield: [{ card: "Tribal Flag", chosenType: "Cat" }, "Savannah Lions", "Grizzly Bears"] }, {}] },
    expect: [
      { chars: "Savannah Lions", power: 3 },
      { chars: "Grizzly Bears", power: 2 },
    ],
  });
});
