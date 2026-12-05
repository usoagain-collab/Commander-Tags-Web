// Printed cards for engine tests and benchmarks: basic lands, vanilla creatures, a do-nothing instant and
// sorcery, and one card of each multi-face layout PR 1 handles. Oracle ids here are made up.

import { face } from "./cards";
import omoDeck from "./fixtures/omo-deck.json";
import type { CardDef, FaceDef, Layout } from "./types";

const card = (oracleId: string, layout: Layout, ...faces: FaceDef[]): CardDef => ({ oracleId, layout, faces, script: null });
const basic = (name: string, sub: string) => card(`test-${name.toLowerCase()}`, "normal", face({ name, typeLine: `Basic Land — ${sub}` }));

export const PLAINS = basic("Plains", "Plains");
export const ISLAND = basic("Island", "Island");
export const SWAMP = basic("Swamp", "Swamp");
export const MOUNTAIN = basic("Mountain", "Mountain");
export const FOREST = basic("Forest", "Forest");
export const TUNDRA = card("test-tundra", "normal", face({ name: "Tundra", typeLine: "Land — Plains Island" }));

export const BEARS = card("test-bears", "normal", face({ name: "Grizzly Bears", typeLine: "Creature — Bear", manaCost: "{1}{G}", power: "2", toughness: "2" }));
export const SAVANNAH_LIONS = card("test-lions", "normal", face({ name: "Savannah Lions", typeLine: "Creature — Cat", manaCost: "{W}", power: "2", toughness: "1" }));
export const HILL_GIANT = card("test-giant", "normal", face({ name: "Hill Giant", typeLine: "Creature — Giant", manaCost: "{3}{R}", power: "3", toughness: "3" }));
export const ORNITHOPTER = card("test-ornithopter", "normal", face({ name: "Ornithopter", typeLine: "Artifact Creature — Thopter", manaCost: "{0}", power: "0", toughness: "2" }));
export const WALL_OF_NOTHING = card("test-zero-toughness", "normal", face({ name: "Shade of Nothing", typeLine: "Creature — Shade", manaCost: "{B}", power: "1", toughness: "0" }));
export const COLOSSUS = card("test-colossus", "normal", face({ name: "Big Colossus", typeLine: "Artifact Creature — Golem", manaCost: "{7}", power: "7", toughness: "7" }));
export const WASTES_GOLEM = card("test-colorless", "normal", face({ name: "Eldrazi Drone", typeLine: "Creature — Eldrazi", manaCost: "{C}", power: "1", toughness: "1" }));

export const QUICK_SPELL = card("test-instant", "normal", face({ name: "Quick Thought", typeLine: "Instant", manaCost: "{U}" }));
export const SLOW_SPELL = card("test-sorcery", "normal", face({ name: "Slow Thought", typeLine: "Sorcery", manaCost: "{1}{B}" }));
export const X_SPELL = card("test-x", "normal", face({ name: "Fireball-ish", typeLine: "Sorcery", manaCost: "{X}{R}" }));
export const PLANESWALKER = card("test-walker", "normal", face({ name: "Test Walker", typeLine: "Legendary Planeswalker — Tester", manaCost: "{2}{W}", loyalty: "3" }));

export const MDFC = card(
  "test-mdfc",
  "modal_dfc",
  face({ name: "Spell Side", typeLine: "Sorcery", manaCost: "{2}{G}" }),
  face({ name: "Land Side", typeLine: "Land — Forest" }),
);
export const TRANSFORMER = card(
  "test-transform",
  "transform",
  face({ name: "Day Wolf", typeLine: "Creature — Wolf", manaCost: "{1}{G}", power: "2", toughness: "2" }),
  face({ name: "Night Wolf", typeLine: "Creature — Werewolf", power: "4", toughness: "4", colors: ["G"] }),
);
export const ADVENTURER = card(
  "test-adventure",
  "adventure",
  face({ name: "Brave Knight", typeLine: "Creature — Human Knight", manaCost: "{1}{W}", power: "2", toughness: "2" }),
  face({ name: "Quick Quest", typeLine: "Instant — Adventure", manaCost: "{W}" }),
);
export const SPLIT = card(
  "test-split",
  "split",
  face({ name: "Fire", typeLine: "Instant", manaCost: "{1}{R}" }),
  face({ name: "Ice", typeLine: "Instant", manaCost: "{1}{U}" }),
);

export const ROOM = card(
  "test-room",
  "room",
  face({ name: "Front Door", typeLine: "Enchantment — Room", manaCost: "{1}{W}" }),
  face({ name: "Back Door", typeLine: "Enchantment — Room", manaCost: "{2}{B}" }),
);

/** engine 0.32.0: a Siege (310.12) with no script: its defense counters, protector and defeat trigger come from the rules. */
export const SIEGE = card(
  "test-siege",
  "transform",
  face({ name: "Test Siege", typeLine: "Battle — Siege", manaCost: "{1}{G}", defense: "3" }),
  face({ name: "Test Victor", typeLine: "Creature — Giant", power: "3", toughness: "3", colors: ["G"] }),
);

/** n copies of each card, in order. */
export function deckOf(...entries: [CardDef, number][]): CardDef[] {
  return entries.flatMap(([c, n]) => Array<CardDef>(n).fill(c));
}

/** A mixed deck that touches every PR 1 path. */
export function mixedDeck(size: number): CardDef[] {
  const pool: CardDef[] = [
    PLAINS, ISLAND, SWAMP, MOUNTAIN, FOREST, TUNDRA, FOREST, ISLAND, PLAINS, MOUNTAIN,
    BEARS, SAVANNAH_LIONS, HILL_GIANT, ORNITHOPTER, WALL_OF_NOTHING, COLOSSUS, WASTES_GOLEM,
    QUICK_SPELL, SLOW_SPELL, X_SPELL, PLANESWALKER, MDFC, TRANSFORMER, ADVENTURER, SPLIT, ROOM, SIEGE,
  ];
  return Array.from({ length: size }, (_, i) => pool[i % pool.length]);
}

// ---------------------------------------------------------------- PR 3: combat keywords and commanders

/** A plain creature with printed keywords (a tiny card script holding only keyword abilities). */
export function creature(name: string, manaCost: string, pt: string, keywords: (string | Record<string, unknown>)[] = [], typeLine = "Creature — Test"): CardDef {
  const [power, toughness] = pt.split("/");
  const abilities = keywords.map((k) => (typeof k === "string" ? { kind: "keyword", keyword: k } : { kind: "keyword", ...k }));
  return {
    oracleId: `test-${name.toLowerCase().replace(/[^a-z]+/g, "-")}`,
    layout: "normal",
    faces: [face({ name, typeLine, manaCost, power, toughness })],
    script: abilities.length ? ({ schema: "dg-card/1", oracleId: `test-${name}`, name, faces: [{ abilities }] } as unknown as CardDef["script"]) : null,
  };
}

export const DRAKE = creature("Sky Drake", "{1}{U}", "2/2", ["flying"]);
export const SPIDER = creature("Tall Spider", "{1}{G}", "1/3", ["reach"]);
export const DUELIST = creature("Quick Duelist", "{1}{W}", "2/1", ["first strike"]);
export const TWIN = creature("Twin Blade", "{R}", "3/3", ["double strike"]);
export const STINGER = creature("Venom Stinger", "{B}", "1/1", ["deathtouch"]);
export const LEECH = creature("Life Leech", "{1}{W}", "2/2", ["lifelink"]);
export const RHINO = creature("Trample Rhino", "{2}{G}", "4/4", ["trample"]);
export const GUARD = creature("Watch Guard", "{1}{W}", "2/3", ["vigilance"]);
export const BRUTE = creature("Menace Brute", "{2}{B}", "3/3", ["menace"]);
export const WALL = creature("Stone Wall", "{1}", "0/5", ["defender"], "Artifact Creature — Wall");
export const RUNNER = creature("Hasty Runner", "{R}", "2/1", ["haste"]);
export const WHITE_KNIGHT = creature("Pro-Black Knight", "{W}{W}", "2/2", [{ keyword: "protection", from: ["black"] }]);

/** Commanders for tests: legendary creatures (903.3). */
export const RAVAGER = creature("Ravager of the Wilds", "{1}{G}", "7/7", [], "Legendary Creature — Beast");
export const PARTNER_A = creature("Partner Alpha", "{W}", "1/1", [{ keyword: "partner" }], "Legendary Creature — Human");
export const PARTNER_B = creature("Partner Beta", "{U}", "1/1", [{ keyword: "partner" }], "Legendary Creature — Human");
export const LEGEND = creature("Lone Legend", "{1}", "1/1", [], "Legendary Artifact Creature — Golem");
export const COMPANION = creature("Faithful Companion", "{1}{G}", "3/3", [{ keyword: "companion", condition: "any" }]);

/** Every combat keyword creature, for random games. */
export const COMBAT_CARDS: CardDef[] = [DRAKE, SPIDER, DUELIST, TWIN, STINGER, LEECH, RHINO, GUARD, BRUTE, WALL, RUNNER, WHITE_KNIGHT, LEGEND];

/** A mixed deck with combat keyword creatures mixed in (PR 3 random games). With `layers` (PR 4c), one land slot
 *  in four and one spell slot in eight hold a card with a continuous effect instead. */
export function combatDeck(size: number, layers = false): CardDef[] {
  const lands = [FOREST, MOUNTAIN, PLAINS, ISLAND, SWAMP];
  const layer = (i: number) => LAYER_CARDS[(i + size) % LAYER_CARDS.length];
  // Half the spells are combat keyword creatures; of the rest, three in four have triggered abilities (PR 4a).
  // One land slot in four holds a card with a replacement or prevention effect instead (PR 4b).
  return Array.from({ length: size }, (_, i) =>
    i % 8 === 6
      ? REPLACEMENT_CARDS[(Math.floor(i / 8) + size) % REPLACEMENT_CARDS.length]
      : layers && i % 8 === 2
        ? layer(Math.floor(i / 8))
        : i % 2 === 0
          ? lands[(i / 2) % lands.length]
          : i % 4 === 1
            ? COMBAT_CARDS[Math.floor(i / 4) % COMBAT_CARDS.length]
            : i % 16 === 15
              ? layers
                ? layer(Math.floor(i / 16) + 5)
                : mixedDeck(26)[i % 26]
              : TRIGGER_CARDS[Math.floor(i / 4) % TRIGGER_CARDS.length],
  );
}

/** Simple targeted instants (tiny card scripts) for Commander tests. */
function targetSpell(name: string, manaCost: string, step: string): CardDef {
  return {
    oracleId: `test-${name.toLowerCase().replace(/[^a-z]+/g, "-")}`,
    layout: "normal",
    faces: [face({ name, typeLine: "Instant", manaCost })],
    script: { schema: "dg-card/1", oracleId: `test-${name}`, name, faces: [{ abilities: [{ kind: "spell", targets: [{ id: "t", select: { type: "creature" } }], effect: [{ [step]: "$t" }] }] }] } as unknown as CardDef["script"],
  };
}
export const KILL = targetSpell("Test Kill", "{B}", "destroy");
export const BOUNCE = targetSpell("Test Bounce", "{U}", "bounce");
export const BANISH = targetSpell("Test Banish", "{W}", "exile");
export const DEATHTOUCH_TRAMPLER = creature("Venom Rhino", "{2}{B}{G}", "5/5", ["deathtouch", "trample"]);

// ---------------------------------------------------------------- PR 4a: triggered abilities

/** A card with a small hand-written script (abilities as the card language writes them). */
export function scripted(name: string, typeLine: string, manaCost: string | null, abilities: Record<string, unknown>[], pt?: string): CardDef {
  const [power, toughness] = pt ? pt.split("/") : [null, null];
  const oracleId = `test-${name.toLowerCase().replace(/[^a-z]+/g, "-")}`;
  return {
    oracleId,
    layout: "normal",
    faces: [face({ name, typeLine, manaCost, power, toughness })],
    script: { schema: "dg-card/1", oracleId, name, faces: [{ abilities }] } as unknown as CardDef["script"],
  };
}

const trig = (when: Record<string, unknown>, effect: Record<string, unknown>[], extra: Record<string, unknown> = {}) => ({ kind: "triggered", when, effect, ...extra });

/** "When this enters, you gain 2 life." */
export const HEALER = scripted("Gentle Healer", "Creature — Cleric", "{1}", [trig({ event: "enters", object: "self" }, [{ gainLife: 2 }])], "1/2");
/** "When this dies, draw a card." */
export const MOURNER = scripted("Grave Mourner", "Creature — Spirit", "{1}", [trig({ event: "dies", object: "self" }, [{ draw: 1 }])], "2/1");
/** "At the beginning of your upkeep, each opponent loses 1 life." */
export const DRAINER = scripted("Slow Drainer", "Creature — Vampire", "{2}", [trig({ event: "beginStep", step: "upkeep", player: "you" }, [{ loseLife: { players: "opponent", amount: 1 } }])], "2/2");
/** "Whenever a creature dies, you gain 1 life." (603.10a's example artifact) */
export const SOUL_JAR = scripted("Soul Jar", "Artifact", "{1}", [trig({ event: "dies" }, [{ gainLife: 1 }])]);
/** "Whenever this attacks, put a +1/+1 counter on it." */
export const STRIKER = scripted("Eager Striker", "Creature — Warrior", "{1}", [trig({ event: "attacks", object: "self" }, [{ addCounters: { on: "self", kind: "+1/+1" } }])], "2/2");
/** "When this enters, destroy target artifact." */
export const SMASHER = scripted("Relic Smasher", "Creature — Ogre", "{2}", [trig({ event: "enters", object: "self" }, [{ destroy: "$t" }], { targets: [{ id: "t", select: { type: "artifact" } }] })], "3/2");

/** "When this enters, you gain 1 life. When this enters, draw a card." Two triggers at once: its controller orders them (603.3b). */
export const TWIN_OMEN = scripted("Twin Omen", "Creature — Bird", "{1}", [trig({ event: "enters", object: "self" }, [{ gainLife: 1 }]), trig({ event: "enters", object: "self" }, [{ draw: 1 }])], "1/1");

/** Trigger cards for random games (PR 4a). Their costs are generic, so any land pays for them. */
export const TRIGGER_CARDS: CardDef[] = [HEALER, MOURNER, DRAINER, SOUL_JAR, STRIKER, SMASHER, TWIN_OMEN];

// ---------------------------------------------------------------- PR 4b: replacement and prevention effects

const replacement = (replaces: Record<string, unknown>, w: unknown, extra: Record<string, unknown> = {}) => ({ kind: "replacement", replaces, with: w, ...extra });

/** Doubling Season's counters half, for any counters on your permanents. */
export const COUNTER_DOUBLER = scripted("Counter Doubler", "Enchantment", "{2}", [replacement({ event: "putCounters", on: { kind: "permanent", controller: "you" } }, { multiplyCount: 2 })]);
/** Hardened Scales' shape. */
export const SCALES = scripted("Test Scales", "Enchantment", "{1}", [replacement({ event: "putCounters", kind: "+1/+1", on: { type: "creature", controller: "you" } }, { addCount: 1 })]);
/** Furnace of Rath's shape, for damage to you only. */
export const PAIN_DOUBLER = scripted("Pain Doubler", "Enchantment", "{2}", [replacement({ event: "damage", to: "you" }, { multiplyCount: 2 })]);
/** Rest in Peace's replacement half. */
export const EXILE_FIELD = scripted("Exile Field", "Enchantment", "{2}", [replacement({ event: "zoneChange", to: "graveyard" }, { moveTo: "exile" })]);
/** "{1}: Regenerate this creature." */
export const REGENERATOR = scripted("Test Skeleton", "Creature — Skeleton", "{1}", [{ kind: "activated", cost: ["{1}"], effect: [{ regenerate: "self" }] }], "1/1");
/** "This creature enters with two +1/+1 counters on it." (a self-replacement, 614.15) */
export const GROWER = scripted("Test Hydra", "Creature — Hydra", "{2}", [replacement({ event: "enters", object: "self" }, { enterWithCounters: { kind: "+1/+1", amount: 2 } }, { self: true })], "0/0");
/** "Prevent the next 2 damage that would be dealt to you this turn." */
export const SMALL_SHIELD = scripted("Small Shield", "Instant", "{1}", [{ kind: "spell", effect: [{ addReplacement: { replaces: { event: "damage", to: "you" }, with: { prevent: "all" }, shield: 2 } }] }]);
/** "Creatures your opponents control enter tapped." */
export const TAPPER = scripted("Test Tapper", "Artifact", "{2}", [replacement({ event: "enters", object: { type: "creature", controller: "opponent" } }, { enterTapped: true })]);

/** Replacement cards for random games (PR 4b). Generic costs, like the trigger cards. */
export const REPLACEMENT_CARDS: CardDef[] = [COUNTER_DOUBLER, SCALES, PAIN_DOUBLER, EXILE_FIELD, REGENERATOR, GROWER, SMALL_SHIELD, TAPPER];


// ---------------------------------------------------------------- PR 4c: continuous effects (layers)

const statik = (...effects: unknown[]) => ({ kind: "static", effects });
const cont = (affects: unknown, d: Record<string, unknown>, extra: Record<string, unknown> = {}) => ({ continuous: { affects, do: d, ...extra } });
const tgtSpell = (name: string, effect: unknown[], select: Record<string, unknown> = { type: "creature" }) =>
  scripted(name, "Instant", "{1}", [{ kind: "spell", targets: [{ id: "t", select }], effect }]);

/** Glorious Anthem's shape. */
export const ANTHEM = scripted("Test Anthem", "Enchantment", "{2}", [statik(cont({ select: { type: "creature", controller: "you" } }, { modifyPT: [1, 1] }))]);
/** Humility's shape. */
export const HUMBLER = scripted("Test Humbler", "Enchantment", "{3}", [statik(cont({ select: { type: "creature" } }, { removeAllAbilities: true, setBasePT: [1, 1] }))]);
/** Opalescence's shape. */
export const OPAL = scripted("Test Opal", "Enchantment", "{3}", [statik(cont({ select: { type: "enchantment", other: true } }, { addTypes: ["creature"], setBasePT: [{ manaValue: "$each" }, { manaValue: "$each" }] }))]);
/** Blood Moon's shape, on every land that isn't basic. */
export const MOON = scripted("Test Moon", "Enchantment", "{2}", [statik(cont({ select: { type: "land", not: { supertype: "basic" } } }, { setLandSubtypes: ["Mountain"] }))]);
/** Urborg's shape, as a land. */
export const SWAMP_MAKER = scripted("Test Tomb", "Legendary Land", null, [statik(cont({ select: { type: "land" } }, { addSubtypes: ["Swamp"] }))]);
/** Control Magic's shape. */
export const THIEF_AURA = scripted("Test Control", "Enchantment — Aura", "{3}", [{ kind: "keyword", keyword: "enchant", select: { type: "creature" } }, statik(cont({ attachedTo: "self" }, { setController: "you" }))]);
/** Act of Treason's shape. */
export const BORROW = tgtSpell("Test Borrow", [{ gainControl: { object: "$t", duration: "endOfTurn" } }, { untap: "$t" }, cont("$t", { gainAbility: { keyword: "haste" } }, { duration: "endOfTurn" })]);
/** Giant Growth, Turn to Frog and Twisted Image's shapes. */
export const PUMP = tgtSpell("Test Pump", [cont("$t", { modifyPT: [3, 3] }, { duration: "endOfTurn" })]);
export const FROG = tgtSpell("Test Frog", [cont("$t", { removeAllAbilities: true, setCreatureTypes: ["Frog"], setColors: ["blue"], setBasePT: [1, 1] }, { duration: "endOfTurn" })]);
export const SWITCH = tgtSpell("Test Switch", [cont("$t", { switchPT: true }, { duration: "endOfTurn" })]);
/** Twincast's shape, for any spell. */
export const ECHO = tgtSpell("Test Echo", [{ copy: { object: "$t" } }], { kind: "spell" });
/** Clone's shape. */
export const MIMIC = scripted("Test Mimic", "Creature — Shapeshifter", "{3}", [
  { kind: "replacement", self: true, replaces: { event: "enters", object: "self" }, with: [{ may: { do: [{ choose: { select: { type: "creature", zone: "battlefield" }, as: "orig" } }, cont("self", { copyOf: "$orig" })] } }] },
], "0/0");
/** Switcheroo's shape. */
export const SWAPPER = scripted("Test Swap", "Sorcery", "{3}", [
  { kind: "spell", targets: [{ id: "a", select: { type: "creature" } }, { id: "b", select: { type: "creature" }, differentFrom: "$a" }], effect: [{ exchangeControl: { objects: { union: ["$a", "$b"] } } }] },
]);

/** Layer cards for random games (PR 4c). */
export const LAYER_CARDS: CardDef[] = [ANTHEM, HUMBLER, OPAL, MOON, SWAMP_MAKER, THIEF_AURA, BORROW, PUMP, FROG, SWITCH, ECHO, MIMIC, SWAPPER];

// ---------------------------------------------------------------- PR 5: a real deck with no scripts


type OmoRow = [string, string, string, string, string, string?, string?];

function printedCard([name, layout, cost, typeLine, text, power, toughness]: OmoRow): CardDef {
  const names = name.split(" // ");
  const costs = cost.split(" // ");
  const types = typeLine.split(" // ");
  const texts = text.split(" // ");
  const faces = names.map((n, i) =>
    face({ name: n, typeLine: types[i] ?? types[0], manaCost: costs[i] ? costs[i] : null, oracleText: texts[i] ?? "", ...(i === 0 ? { power: power ?? null, toughness: toughness ?? null } : {}) }),
  );
  return { oracleId: `omo-${name.toLowerCase().replace(/[^a-z0-9]+/g, "-")}`, layout: layout as Layout, faces, script: null };
}

/** The Omo test deck (fixtures/omo-deck.json) with no scripts at all: 99 cards and the commander, every card a manual card. */
export function omoManualDeck(): { commander: CardDef; deck: CardDef[]; distinct: CardDef[] } {
  const commander = printedCard(omoDeck.commander as OmoRow);
  const distinct = (omoDeck.cards as unknown as [number, ...OmoRow][]).map(([, ...row]) => printedCard(row));
  const deck = (omoDeck.cards as unknown as [number, ...OmoRow][]).flatMap(([n], i) => Array<CardDef>(n).fill(distinct[i]));
  return { commander, deck, distinct };
}
