// Shared pieces (engine 0.33.0, David, Dec 1, 2026; more in 0.34.0): standard Magic abilities written once, by name, that card
// scripts call instead of writing the same JSON out by hand. A script writes
//
//   { "kind": "piece", "piece": "manaOneOf", "colors": ["B", "G"] }
//
// and `expandPieces` turns it into the full ability before the schema check, so the engine only ever sees plain
// abilities. A template's "@name" strings are its parameters. `id`, `notes` and the gate fields (level, station,
// infinity, solved) on the reference are kept on the expanded ability.
//
// `npm run compiler -- shared` (docs/compiler/shared.md) lists abilities still written out in 3+ scripts: each
// is a candidate for a new piece here. `npm run compiler -- pieces` rewrites scripts to call the pieces.

import type { Json, JsonObject } from "./script-types";

export type PieceDef = {
  /** What the piece says on the card, in Oracle wording. */
  says: string;
  /** Parameter names and what each one is. */
  params: Record<string, string>;
  template: JsonObject;
};

const ENTERS_SELF = { event: "enters", object: "self" };
const etbReplacement = (w: Json): JsonObject => ({ kind: "replacement", replaces: ENTERS_SELF, self: true, with: w });

export const PIECES: Record<string, PieceDef> = {
  // ---- lands and other permanents as they enter
  entersTapped: { says: "This enters tapped.", params: {}, template: etbReplacement({ enterTapped: true }) },
  entersTappedIf: {
    says: "This enters tapped if <condition> (or: unless the opposite).",
    params: { if: "the condition under which it enters tapped" },
    template: { if: "@if", kind: "replacement", replaces: ENTERS_SELF, self: true, with: { enterTapped: true } },
  },
  entersTappedUnlessPay: {
    says: "As this enters, you may pay N life. If you don't, it enters tapped.",
    params: { life: "life to pay" },
    template: etbReplacement([{ unless: { pay: { payLife: "@life" }, player: "you", then: [{ enterTapped: true }] } }]),
  },
  entersWithCounters: {
    says: "This enters with N <kind> counters on it.",
    params: { amount: "a number or number expression ({ x: true } for X)", counter: "the counter kind, e.g. +1/+1" },
    template: etbReplacement({ enterWithCounters: { amount: "@amount", kind: "@counter" } }),
  },
  chooseCreatureTypeAsEnters: {
    says: "As this enters, choose a creature type.",
    params: { as: "the variable the chosen type is kept in" },
    template: etbReplacement([{ choose: { as: "@as", creatureType: true } }]),
  },
  chooseColorAsEnters: {
    says: "As this enters, choose a color.",
    params: { as: "the variable the chosen color is kept in" },
    template: etbReplacement([{ choose: { as: "@as", color: true } }]),
  },
  bounceLandReturn: {
    says: "When this enters, return a land you control to its owner's hand.",
    params: { as: "the variable for the chosen land" },
    template: {
      kind: "triggered",
      when: ENTERS_SELF,
      effect: [{ choose: { as: "@as", count: 1, prompt: "Return a land you control to its owner's hand", select: { controller: "you", type: "land" } } }, { bounce: "$@as" }],
    },
  },
  whenThisEnters: {
    says: "When this enters, <effect>.",
    params: { effect: "the effect steps" },
    template: { kind: "triggered", when: ENTERS_SELF, effect: "@effect" },
  },

  // ---- mana
  manaAnyColor: { says: "{T}: Add one mana of any color.", params: {}, template: { kind: "mana", cost: "tap", add: { anyColor: 1 } } },
  manaOneOf: {
    says: "{T}: Add {X} or {Y}.",
    params: { colors: "the color letters to choose from, e.g. [B, G]" },
    template: { kind: "mana", cost: "tap", add: { oneOf: "@colors" } },
  },
  // engine 0.34.0 (from the cards 3001-4000 report)
  manaAnyColorFor: {
    says: "<cost>: Add one mana of any color.",
    params: { cost: 'the cost besides or with {T}, e.g. "{1}{T}" or ["{1}", "tap"]' },
    template: { kind: "mana", cost: "@cost", add: { anyColor: 1 } },
  },
  manaCommanderColors: { says: "{T}: Add one mana of any color in your commander's color identity.", params: {}, template: { kind: "mana", cost: "tap", add: { commanderColors: true } } },

  // ---- rules a permanent or spell sets
  cantBeCountered: { says: "This spell can't be countered.", params: {}, template: { kind: "static", zone: "stack", effects: [{ ruleEffect: { cantBeCountered: true } }] } },
  noMaxHandSize: { says: "You have no maximum hand size.", params: {}, template: { kind: "static", effects: [{ ruleEffect: { noMaxHandSize: "you" } }] } },
  lookAtTopAnyTime: { says: "You may look at the top card of your library any time.", params: {}, template: { kind: "static", effects: [{ ruleEffect: { lookAtTop: "you" } }] } },
  additionalLands: {
    says: "You may play N additional lands on each of your turns.",
    params: { amount: "how many extra lands" },
    template: { kind: "static", effects: [{ ruleEffect: { additionalLands: "@amount" } }] },
  },
  cantBeBlocked: { says: "This creature can't be blocked.", params: {}, template: { kind: "static", effects: [{ ruleEffect: { cantBeBlocked: "self" } }] } },
  cantBlock: { says: "This creature can't block.", params: {}, template: { kind: "static", effects: [{ ruleEffect: { cantBlock: "self" } }] } },
  doesntUntap: { says: "This doesn't untap during your untap step.", params: {}, template: { kind: "static", effects: [{ ruleEffect: { doesntUntap: "self" } }] } },
  costReduction: {
    says: "<Spells> you cast cost {N} less to cast.",
    params: { amount: "generic mana less", select: "which spells" },
    template: { kind: "static", effects: [{ costReduction: { amount: "@amount", select: "@select" } }] },
  },
  attackTax: {
    says: "Creatures can't attack you unless their controller pays {N} for each of them.",
    params: { cost: "the mana cost per creature" },
    template: { kind: "static", effects: [{ ruleEffect: { attackTax: { cost: "@cost" } } }] },
  },
  hasteForYourCreatures: {
    says: "Creatures you control have haste.",
    params: {},
    template: { kind: "static", effects: [{ continuous: { affects: { controller: "you", type: "creature" }, do: { gainAbility: [{ keyword: "haste" }] }, layer: "6" } }] },
  },
  equippedGets: {
    says: "Equipped (or enchanted) creature gets +N/+M.",
    params: { pt: "[power, toughness] change, e.g. [1, 1]" },
    template: { kind: "static", effects: [{ continuous: { affects: { attachedTo: "self" }, do: { modifyPT: "@pt" }, layer: "7c" } }] },
  },
  ptEqualLands: {
    says: "This creature's power and toughness are each equal to the number of lands you control.",
    params: {},
    template: { kind: "cda", do: { setBasePT: [{ count: { controller: "you", type: "land" } }, { count: { controller: "you", type: "land" } }] } },
  },
  freeIfCommander: {
    says: "If you control a commander, you may cast this spell without paying its mana cost.",
    params: {},
    template: { kind: "cost", name: "free", alternative: "{0}", if: { exists: { commander: true, controller: "you", zone: "battlefield" } } },
  },
  playLandsFromGraveyard: { says: "You may play lands from your graveyard.", params: {}, template: { kind: "static", effects: [{ permission: { from: "graveyard", what: "lands" } }] } },

  // ---- costs
  sacrificeCreatureCost: {
    says: "As an additional cost to cast this spell, sacrifice a creature.",
    params: {},
    template: { kind: "cost", additional: { sacrifice: { select: { controller: "you", type: "creature" } } } },
  },
  sacrificeArtifactOrCreatureCost: {
    says: "As an additional cost to cast this spell, sacrifice an artifact or creature.",
    params: {},
    template: { kind: "cost", additional: { sacrifice: { select: { controller: "you", type: ["artifact", "creature"] } } } },
  },
  discardCardCost: {
    says: "As an additional cost to cast this spell, discard a card.",
    params: {},
    template: { kind: "cost", additional: { discard: { select: { kind: "card" } } } },
  },

  // ---- triggers
  prowess: {
    says: "Prowess (Whenever you cast a noncreature spell, this creature gets +1/+1 until end of turn.)",
    params: {},
    template: {
      kind: "triggered",
      when: { by: "you", event: "cast", object: { not: { type: "creature" } } },
      effect: [{ continuous: { affects: "self", do: { modifyPT: [1, 1] }, duration: "endOfTurn" } }],
    },
  },
  lifeWhenCreatureEnters: {
    says: "Whenever another creature you control enters, you gain N life.",
    params: { amount: "life gained" },
    template: { kind: "triggered", when: { event: "enters", object: { controller: "you", other: true, type: "creature" } }, effect: [{ gainLife: "@amount" }] },
  },
  counterWhenGainLife: {
    says: "Whenever you gain life, put a +1/+1 counter on this creature.",
    params: {},
    template: { kind: "triggered", when: { change: "gain", event: "lifeChange", player: "you" }, effect: [{ addCounters: { amount: 1, kind: "+1/+1", on: "self" } }] },
  },
  enduringReturn: {
    says: "When this dies, if it was a creature, return it to the battlefield under its owner's control. It's an enchantment. (It's not a creature.)",
    params: {},
    template: {
      kind: "triggered",
      when: { event: "dies", object: { self: true, type: "creature" } },
      effect: [{ returnToBattlefield: { becomes: { setTypes: ["enchantment"] }, object: "self", underControlOf: { ownerOf: "self" } } }],
    },
  },
  sacrificeToDraw: {
    says: "<cost>, {T}, Sacrifice this: Draw a card.",
    params: { cost: 'the mana part, e.g. "{1}"' },
    template: { kind: "activated", cost: ["@cost", "tap", { sacrifice: { object: "self" } }], effect: [{ draw: 1 }] },
  },
  fetchBasicLand: {
    says: "{T}, Sacrifice this: Search your library for a basic land card, put it onto the battlefield tapped, then shuffle.",
    params: {},
    template: {
      kind: "activated",
      cost: ["tap", { sacrifice: { object: "self" } }],
      effect: [{ search: { as: "found", select: { supertype: "basic", type: "land" } } }, { move: { objects: "$found", tapped: true, to: "battlefield" } }, { shuffle: "you" }],
    },
  },

  // ---- whole spells
  drawCards: { says: "Draw N cards.", params: { amount: "how many" }, template: { kind: "spell", effect: [{ draw: "@amount" }] } },
  counterTargetSpell: {
    says: "Counter target <spell>.",
    params: { select: 'which spells, e.g. { kind: "spell" } or { kind: "spell", not: { type: "creature" } }' },
    template: { kind: "spell", targets: [{ id: "t", select: "@select" }], effect: [{ counter: "$t" }] },
  },
  destroyTarget: {
    says: "Destroy target <permanent>.",
    params: { select: 'what it can target, e.g. { type: "creature" }' },
    template: { kind: "spell", targets: [{ id: "t", select: "@select" }], effect: [{ destroy: "$t" }] },
  },
  tutorToHand: {
    says: "Search your library for a card, put that card into your hand, then shuffle.",
    params: {},
    template: { kind: "spell", effect: [{ search: { as: "found", select: { kind: "card" } } }, { move: { objects: "$found", to: "hand" } }, { shuffle: "you" }] },
  },

  // ---- engine 0.35.0: from the shared-pieces report after cards 4001-5000
  entersTappedChooseColor: {
    says: "This enters tapped. As it enters, choose a color.",
    params: { as: "the variable the chosen color is kept in" },
    template: etbReplacement([{ enterTapped: true }, { choose: { as: "@as", color: true } }]),
  },
  pingOpponentOnEnter: {
    says: "When this enters, it deals N damage to target opponent.",
    params: { amount: "the damage" },
    template: { kind: "triggered", when: ENTERS_SELF, targets: [{ id: "t", select: { kind: "player", player: "opponent" } }], effect: [{ dealDamage: { amount: "@amount", to: "$t" } }] },
  },
  damageOnOpponentDraw: {
    says: "Whenever an opponent draws a card, this deals N damage to that player.",
    params: { amount: "the damage" },
    template: { kind: "triggered", when: { as: { player: "p" }, event: "draw", player: "opponent" }, effect: [{ dealDamage: { amount: "@amount", to: "$p" } }] },
  },
  extraDrawEachDrawStep: {
    says: "At the beginning of each player's draw step, that player draws an additional card.",
    params: {},
    template: { kind: "triggered", when: { as: { player: "p" }, event: "beginStep", step: "draw" }, effect: [{ draw: { amount: 1, player: "$p" } }] },
  },
  sagaTransformChapter: {
    says: "<chapter> — Exile this Saga, then return it to the battlefield transformed under your control.",
    params: { chapter: "the chapter number" },
    template: { kind: "triggered", when: { chapter: "@chapter", event: "chapter" }, effect: [{ exile: { as: "ex", object: "self" } }, { returnToBattlefield: { object: "$ex", transformed: true, underControlOf: "you" } }] },
  },
  equippedHasKeyword: {
    says: "Equipped (or enchanted) creature has <keyword>.",
    params: { keyword: "the keyword, e.g. double strike" },
    template: { kind: "static", effects: [{ continuous: { affects: { attachedTo: "self" }, do: { gainAbility: [{ keyword: "@keyword" }] }, layer: "6" } }] },
  },
  drawOnCombatDamageToPlayer: {
    says: "Whenever a creature you control deals combat damage to a player, draw a card.",
    params: {},
    template: { kind: "triggered", when: { combat: true, event: "damage", source: { controller: "you", type: "creature" }, to: { kind: "player" } }, effect: [{ draw: 1 }] },
  },
  isChosenType: {
    says: "This is the chosen type in addition to its other types.",
    params: {},
    template: { kind: "static", effects: [{ continuous: { affects: "self", do: { addSubtypes: { chosenType: true } }, layer: "4" } }] },
  },
  creatureSpellsUncounterable: {
    says: "Creature spells you control can't be countered.",
    params: {},
    template: { kind: "static", effects: [{ ruleEffect: { cantBeCountered: { controller: "you", kind: "spell", type: "creature" } } }] },
  },
  attacksEachCombat: { says: "This creature attacks each combat if able.", params: {}, template: { kind: "static", effects: [{ ruleEffect: { mustAttack: "self" } }] } },
  skipYourDrawStep: { says: "Skip your draw step.", params: {}, template: { kind: "static", effects: [{ ruleEffect: { player: "you", skipStep: "draw" } }] } },
  extraPlusOneCounter: {
    says: "If one or more +1/+1 counters would be put on a creature you control, that many plus one are put on it instead.",
    params: {},
    template: { kind: "replacement", replaces: { event: "putCounters", kind: "+1/+1", on: { controller: "you", type: "creature" } }, with: { addCount: 1 } },
  },
  looter: { says: "{T}: Draw a card, then discard a card.", params: {}, template: { kind: "activated", cost: "tap", effect: [{ draw: 1 }, { discard: 1 }] } },
  foodLike: {
    says: "{2}, {T}, Sacrifice this: You gain 3 life.",
    params: {},
    template: { kind: "activated", cost: ["{2}", "tap", { sacrifice: { object: "self" } }], effect: [{ gainLife: 3 }] },
  },

  // ---- doublers
  doubleTokens: {
    says: "If one or more tokens would be created under your control, twice that many are created instead.",
    params: {},
    template: { kind: "replacement", replaces: { controller: "you", event: "createTokens" }, with: { multiplyCount: 2 } },
  },
  doubleLifeGain: {
    says: "If you would gain life, you gain twice that much life instead.",
    params: {},
    template: { kind: "replacement", replaces: { change: "gain", event: "lifeChange", player: "you" }, with: { multiplyCount: 2 } },
  },
};

/** Fields on a piece reference that ride along onto the expanded ability. */
const CARRIED = ["id", "notes", "level", "station", "infinity", "solved"];

function substitute(t: Json, args: JsonObject): Json {
  if (typeof t === "string") {
    if (t.startsWith("@")) return args[t.slice(1)] ?? null;
    if (t.startsWith("$@")) return `$${String(args[t.slice(2)])}`;
    return t;
  }
  if (Array.isArray(t)) return t.map((x) => substitute(x, args));
  if (t && typeof t === "object") {
    const out: JsonObject = {};
    for (const [k, v] of Object.entries(t)) out[k] = substitute(v, args);
    return out;
  }
  return t;
}

export type PieceError = { path: string; message: string };

/** The ability a piece reference stands for, or an error. */
export function expandPiece(ref: JsonObject): { ability?: JsonObject; error?: string } {
  const name = ref.piece;
  if (typeof name !== "string" || !(name in PIECES)) return { error: `"${String(name)}" is not a shared piece (${Object.keys(PIECES).join(", ")})` };
  const def = PIECES[name];
  for (const k of Object.keys(ref)) {
    if (k === "kind" || k === "piece" || CARRIED.includes(k) || k in def.params) continue;
    return { error: `unknown field "${k}" in piece ${name} (parameters: ${Object.keys(def.params).join(", ") || "none"})` };
  }
  for (const p of Object.keys(def.params)) if (!(p in ref)) return { error: `piece ${name} needs "${p}"` };
  const ability = substitute(def.template, ref) as JsonObject;
  for (const k of CARRIED) if (k in ref) ability[k] = ref[k];
  return { ability };
}

/** A copy of the script with every piece reference expanded. Errors name where the reference was. */
export function expandPieces(input: Json, errors: PieceError[], path = ""): Json {
  if (Array.isArray(input)) return input.map((x, i) => expandPieces(x, errors, `${path}[${i}]`));
  if (!input || typeof input !== "object") return input;
  if (input.kind === "piece") {
    const r = expandPiece(input);
    if (r.error) {
      errors.push({ path: path || "piece", message: r.error });
      return input;
    }
    return expandPieces(r.ability!, errors, path);
  }
  const out: JsonObject = {};
  for (const [k, v] of Object.entries(input)) out[k] = expandPieces(v, errors, path ? `${path}.${k}` : k);
  return out;
}

export function hasPieces(input: Json): boolean {
  if (Array.isArray(input)) return input.some(hasPieces);
  if (!input || typeof input !== "object") return false;
  return input.kind === "piece" || Object.values(input).some(hasPieces);
}

// ---------------------------------------------------------------- matching (the rewrite)

const IGNORED = new Set(["text", "reminder", "comment", ...CARRIED]);

function unify(t: Json, v: Json, args: Map<string, Json>): boolean {
  if (typeof t === "string" && t.startsWith("@")) {
    const k = t.slice(1);
    if (args.has(k)) return JSON.stringify(args.get(k)) === JSON.stringify(v);
    args.set(k, v);
    return true;
  }
  if (typeof t === "string" && t.startsWith("$@")) {
    if (typeof v !== "string" || !v.startsWith("$")) return false;
    const k = t.slice(2);
    if (args.has(k)) return args.get(k) === v.slice(1);
    args.set(k, v.slice(1));
    return true;
  }
  if (Array.isArray(t)) return Array.isArray(v) && v.length === t.length && t.every((x, i) => unify(x, v[i], args));
  if (t && typeof t === "object") {
    if (!v || typeof v !== "object" || Array.isArray(v)) return false;
    const tk = Object.keys(t);
    const vk = Object.keys(v).filter((k) => v[k] !== undefined);
    if (tk.length !== vk.length) return false;
    return tk.every((k) => k in v && unify(t[k], v[k], args));
  }
  return t === v;
}

/** The piece reference that says the same as this ability, or null. The most specific piece wins (fewest parameters, then the bigger template). */
export function matchPiece(ability: JsonObject): JsonObject | null {
  const core: JsonObject = {};
  for (const [k, v] of Object.entries(ability)) if (!IGNORED.has(k)) core[k] = v;
  let best: { name: string; args: JsonObject; size: number } | null = null;
  for (const [name, def] of Object.entries(PIECES)) {
    const found = new Map<string, Json>();
    if (!unify(def.template, core, found)) continue;
    const args = Object.fromEntries(found) as JsonObject;
    const n = found.size;
    const size = JSON.stringify(def.template).length;
    if (!best || n < Object.keys(best.args).length || (n === Object.keys(best.args).length && size > best.size)) best = { name, args, size };
  }
  if (!best) return null;
  const ref: JsonObject = { kind: "piece", piece: best.name, ...best.args };
  for (const k of CARRIED) if (k in ability) ref[k] = ability[k];
  return ref;
}
