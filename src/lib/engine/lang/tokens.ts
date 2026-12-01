// Tokens (111): built-in ones (Treasure) and the ones a script defines. A token is an object with a
// CardDef of layout "token" whose script holds its abilities, so it plays like any other permanent.

import { face } from "../cards";
import type { CardDef, Color } from "../types";
import { LANGUAGE_VERSION, type CardScript, type Json, type JsonObject, type TokenScript } from "./script-types";

const COLOR: Record<string, Color> = { white: "W", blue: "U", black: "B", red: "R", green: "G", W: "W", U: "U", B: "B", R: "R", G: "G" };
const cap = (w: string) => w.charAt(0).toUpperCase() + w.slice(1);

/** 111.10a: a Treasure is a colorless Treasure artifact with "{T}, Sacrifice this token: Add one mana of any color." */
export const TREASURE: TokenScript = {
  id: "Treasure",
  name: "Treasure",
  types: ["artifact"],
  subtypes: ["Treasure"],
  abilities: [{ kind: "mana", cost: ["tap", { sacrifice: { object: "self" } }], add: { anyColor: 1 } }],
};

/** 111.10b: a Food is a colorless Food artifact with "{2}, {T}, Sacrifice this token: You gain 3 life." */
export const FOOD: TokenScript = {
  id: "Food",
  name: "Food",
  types: ["artifact"],
  subtypes: ["Food"],
  abilities: [{ kind: "activated", cost: ["{2}", "tap", { sacrifice: { object: "self" } }], effect: [{ gainLife: 3 }] }],
};

/** 111.10f: a Clue is a colorless Clue artifact with "{2}, Sacrifice this token: Draw a card." */
export const CLUE: TokenScript = {
  id: "Clue",
  name: "Clue",
  types: ["artifact"],
  subtypes: ["Clue"],
  abilities: [{ kind: "activated", cost: ["{2}", { sacrifice: { object: "self" } }], effect: [{ draw: 1 }] }],
};

/** 702.174f: "a tapped 1/1 blue Fish creature token"; 702.174i: "an 8/8 blue Octopus creature token". */
export const FISH: TokenScript = { id: "Fish", name: "Fish", types: ["creature"], subtypes: ["Fish"], colors: ["blue"], pt: [1, 1] };
export const OCTOPUS: TokenScript = { id: "Octopus", name: "Octopus", types: ["creature"], subtypes: ["Octopus"], colors: ["blue"], pt: [8, 8] };

/** 111.10s (engine 0.25.0): a Map is a colorless Map artifact with "{1}, {T}, Sacrifice this token: Target creature you control explores. Activate only as a sorcery." */
export const MAP: TokenScript = {
  id: "Map",
  name: "Map",
  types: ["artifact"],
  subtypes: ["Map"],
  abilities: [
    {
      kind: "activated",
      cost: ["{1}", "tap", { sacrifice: { object: "self" } }],
      timing: "sorcery",
      targets: [{ id: "t", select: { type: "creature", controller: "you" } }],
      effect: [{ explore: "$t" }],
    },
  ],
};

/** 111.10c (engine 0.30.0): a Gold is a colorless Gold artifact with "Sacrifice this token: Add one mana of any color." */
export const GOLD: TokenScript = {
  id: "Gold",
  name: "Gold",
  types: ["artifact"],
  subtypes: ["Gold"],
  abilities: [{ kind: "mana", cost: [{ sacrifice: { object: "self" } }], add: { anyColor: 1 } }],
};

/**
 * 701.53a (engine 0.35.0): an Incubator is a colorless Incubator artifact with "{2}: Transform this artifact"; its back
 * face is a 0/0 colorless Phyrexian artifact creature named Phyrexian Token. Played here as an effect that makes it
 * that back face for good (its counters stay).
 */
export const INCUBATOR: TokenScript = {
  id: "Incubator",
  name: "Incubator",
  types: ["artifact"],
  subtypes: ["Incubator"],
  abilities: [
    {
      kind: "activated",
      cost: ["{2}"],
      effect: [
        { continuous: { layer: "3", affects: "self", do: { setName: "Phyrexian Token" } } },
        { continuous: { layer: "4", affects: "self", do: { addTypes: ["creature"], removeSubtypes: ["Incubator"], addSubtypes: ["Phyrexian"] } } },
        { continuous: { layer: "6", affects: "self", do: { removeAllAbilities: true } } },
        { continuous: { layer: "7b", affects: "self", do: { setBasePT: [0, 0] } } },
      ],
    },
  ],
};

// engine 0.16.0: Food, Clue, Fish and Octopus are built in too (gift, Academy Manufactor, Peregrin Took); engine 0.25.0: Map;
// engine 0.35.0: Incubator
export const BUILT_IN_TOKENS: Record<string, TokenScript> = { Treasure: TREASURE, Food: FOOD, Clue: CLUE, Fish: FISH, Octopus: OCTOPUS, Map: MAP, Gold: GOLD, Incubator: INCUBATOR };

export function tokenDef(t: TokenScript): CardDef {
  const types = t.types.map(cap);
  const typeLine = [...(t.supertypes ?? []).map(cap), ...types].join(" ") + (t.subtypes?.length ? ` — ${t.subtypes.join(" ")}` : "");
  const script: CardScript = {
    schema: LANGUAGE_VERSION,
    oracleId: `token-${t.id}`,
    name: t.name,
    faces: [{ abilities: (t.abilities ?? []).map((a) => ("kind" in a ? a : { kind: "keyword", ...(a as object) }) as never) }],
  };
  return {
    oracleId: `token:${t.name}`,
    layout: "token",
    faces: [
      face({
        name: t.name,
        typeLine,
        power: t.pt ? String(t.pt[0]) : null,
        toughness: t.pt ? String(t.pt[1]) : null,
        colors: (t.colors ?? []).map((c) => COLOR[c]).filter(Boolean),
      }),
    ],
    script,
  };
}

/** engine 0.16.0: whether a token fits a pattern's `token: { type, subtype, name }` (each a word or a list of them). */
export function tokenFits(def: CardDef, f: Json | undefined): boolean {
  if (f === undefined || f === null || typeof f !== "object" || Array.isArray(f)) return true;
  const line = def.faces[0].typeLine.toLowerCase().split(/[\s—-]+/);
  const any = (v: Json | undefined, test: (w: string) => boolean) => v === undefined || (Array.isArray(v) ? v : [v]).some((w) => test(String(w).toLowerCase()));
  const w = f as JsonObject;
  return any(w.type, (t) => line.includes(t)) && any(w.subtype, (t) => line.includes(t)) && any(w.name, (n) => def.faces[0].name.toLowerCase() === n);
}

