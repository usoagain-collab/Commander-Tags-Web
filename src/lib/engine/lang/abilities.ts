// Which abilities an object has, read from its card script (docs/card-language.md, "Abilities").
// Until the layer system (PR 4c) an object's abilities are its printed ones: the script of the face whose
// printed characteristics apply (cards.ts `printedFaceIndex`). Keywords that are activated abilities in the
// rules (cycling 702.29, equip 702.6, crew 702.122) become activated abilities here.

import { printedFaceIndex } from "../cards";
import { intrinsicMana, bundleOf, COLORS } from "../mana";
import type { AbilityInstance, CardDef, GameObject, ManaType } from "../types";
import type { Ability, Json, JsonObject, Step } from "./script-types";
import type { ManaReader } from "./eval";

export type ScriptAbility = { ability: Ability; face: number; index: number };

/** The printed abilities of the face that counts right now (both halves for a split card off the stack). */
export function printedAbilities(o: GameObject): ScriptAbility[] {
  const script = o.def.script;
  if (!script || o.status.faceDown) return [];
  const idx = printedFaceIndex(o);
  const faces = idx === "all" ? script.faces.map((_, i) => i) : [idx];
  return faces.flatMap((face) => (script.faces[face]?.abilities ?? []).flatMap((ability, index) => (gateOpen(o, ability) ? [{ ability, face, index }] : [])));
}

/**
 * 717.2a, 722.2a: whether an ability gated by a class level or a station threshold exists on this object now.
 * engine 0.28.0: `infinity` (702.186b: "As long as this permanent is harnessed, it has [ability]") and `solved`
 * (702.169b-d: a Case's "Solved —" ability works only while it is solved).
 */
export function gateOpen(o: { classLevel?: number; counters: Record<string, number>; harnessed?: boolean; solved?: boolean }, a: Ability): boolean {
  if (typeof a.level === "number" && (o.classLevel ?? 1) < a.level) return false;
  if (typeof a.station === "number" && (o.counters.charge ?? 0) < a.station) return false;
  if (a.infinity === true && !o.harnessed) return false;
  if (a.solved === true && !o.solved) return false;
  return true;
}

export function abilityAt(o: GameObject, face: number, index: number): Ability | undefined {
  return o.def.script?.faces[face]?.abilities[index];
}

// ---------------------------------------------------------------- costs

export type CostPart =
  | { mana: string }
  | { tap: true }
  | { untap: true }
  | { payLife: Json }
  | { sacrifice: JsonObject }
  | { discard: JsonObject }
  | { exile: JsonObject }
  | { removeCounters: JsonObject }
  | { tapCreatures: JsonObject }
  // 602.2, 701.26a: "Tap an untapped creature you control": { select, count? }, any of them, summoning sick or not
  | { tapUntapped: JsonObject }
  // 602.2 (engine 0.22.0): "Untap a tapped creature you control" (Halo Fountain): { select, count? }
  | { untapTapped: JsonObject }
  // engine 0.19.0: "Return two lands you control to their owner's hand" ({ object: self } or { select, count }),
  // "Mill a card" (a number), "Put a -1/-1 counter on this creature" ({ kind, amount? }, on itself)
  | { returnToHand: JsonObject }
  | { mill: Json }
  | { putCounters: JsonObject }
  // engine 0.23.0, 701.43a: "Exert this permanent" ({ exert: true }); always payable (701.43b)
  | { exert: true }
  // engine 0.25.0, 107.14: "{E}{E}{E}" ({ energy: 3 }): remove that many energy counters from yourself
  | { energy: number };

/** A cost as written in a script, as a list of parts. "{1}{T}" is { mana: "{1}" } and { tap }. */
export function costParts(cost: Json | undefined): CostPart[] {
  if (cost === undefined || cost === null || cost === "") return [];
  if (Array.isArray(cost)) return cost.flatMap((c) => costParts(c));
  if (typeof cost === "string") {
    if (cost === "tap") return [{ tap: true }];
    if (cost === "untap") return [{ untap: true }];
    const out: CostPart[] = [];
    if (cost.includes("{T}")) out.push({ tap: true });
    if (cost.includes("{Q}")) out.push({ untap: true });
    const mana = cost.replace(/\{[TQ]\}/g, "");
    if (mana) out.unshift({ mana });
    return out;
  }
  if (typeof cost === "object") {
    const [k] = Object.keys(cost);
    const v = (cost as JsonObject)[k];
    if (k === "life") return [{ payLife: v }];
    // 701.67a (engine 0.35.0): "waterbend {N}": pay {N}, tapping any of your untapped artifacts and creatures for {1} each
    if (k === "waterbend" && typeof v === "number") return [{ mana: `{${v}}` }, { tapUntapped: { select: { type: ["artifact", "creature"], controller: "you" }, count: v, upTo: true, reduceEach: 1 } } as CostPart];
    return [{ [k]: v } as CostPart];
  }
  return [];
}

export const manaPart = (parts: CostPart[]): string => parts.map((p) => ("mana" in p ? p.mana : "")).join("");

// ---------------------------------------------------------------- mana abilities

/** One mana ability an object has: intrinsic from a basic land type (305.6) or from its script (605). */
export type ManaAbility = {
  index: number;
  parts: CostPart[];
  options: ManaType[][];
  fromScript: boolean;
  /** 605.1a: what else it does as it resolves (a pain land's damage, a Talisman's), run right after the mana is added. */
  effect?: Step[];
  /** 602.5b: "Activate only if ..." (Tainted Field, Mox Opal's metalcraft). */
  if?: Json;
  /** 106.6: "Spend this mana only to ...": what its mana can pay for ({ spells?, abilities?, uncounterable? }). */
  spend?: JsonObject;
  /** engine 0.19.0 (602.5d): "Activate only as an instant": only while its controller has priority, not mid-payment. */
  instant?: boolean;
  /**
   * 106.6 (engine 0.22.0): its mana can be spent on anything, but spent to cast a spell matching `spells` it does more:
   * `effect` is a triggered ability that triggers when that mana is spent (603.7a), `counters` the counters that spell's
   * permanent enters with (614.1c) (Path of Ancestry, Opal Palace).
   */
  rider?: JsonObject;
  /** 602.5b (engine 0.22.0): "Activate only once each turn" (Vivi Ornitier). */
  limit?: "oncePerTurn";
};

/** 106.6: how a mana ability's mana may be spent: its restriction, or (engine 0.22.0) anything, with a rider. */
export const spendOf = (m: ManaAbility): JsonObject | undefined => m.spend ?? (m.rider ? { any: true, rider: m.rider } : undefined);

/** Mana abilities from an object's abilities after layers (`chars(s, id).abilities`) and its land types (305.6). */
export function manaAbilitiesOf(abilities: AbilityInstance[], subtypes: string[], read?: ManaReader, zone = "battlefield"): ManaAbility[] {
  const out: ManaAbility[] = zone === "battlefield" ? intrinsicMana(subtypes).map((m, index) => ({ index, parts: [{ tap: true }], options: [[m]], fromScript: false })) : [];
  for (const a of abilities) {
    if (a.ability.kind !== "mana") continue;
    // engine 0.18.0 (113.6, 605.1a): a mana ability that works from another zone ("Exile this card from your hand:
    // Add {G}", Elvish Spirit Guide) says `zone`; it counts only there
    if (((a.ability.zone as string | undefined) ?? "battlefield") !== zone) continue;
    out.push({
      index: out.length,
      parts: costParts(a.ability.cost),
      options: manaOptions(a.ability.add, read),
      fromScript: true,
      ...(Array.isArray(a.ability.effect) && a.ability.effect.length ? { effect: a.ability.effect as Step[] } : {}),
      ...(a.ability.if !== undefined ? { if: a.ability.if } : {}),
      ...(a.ability.spend !== undefined ? { spend: a.ability.spend as JsonObject } : {}),
      ...(a.ability.instant === true ? { instant: true } : {}),
      ...(a.ability.rider !== undefined ? { rider: a.ability.rider as JsonObject } : {}),
      ...(a.ability.limit === "oncePerTurn" ? { limit: "oncePerTurn" as const } : {}),
    });
  }
  return out;
}

/**
 * The bundles a mana ability can add, one per color choice (106.1b). An amount may be a number expression
 * ("{G} for each creature you control", read as the ability resolves, 605.3b); "chosen" is the color chosen as
 * the source entered (607.2d) and `commanderColors` the controller's commander's color identity (903.4).
 * No color to choose from (no commander, 903.4f; no color chosen) means no bundle, so it can't be activated.
 */
function manaOptions(add: Json | undefined, read?: ManaReader): ManaType[][] {
  const amount = (e: Json | undefined) => (e === undefined ? 1 : typeof e === "number" ? e : read ? Math.max(0, read.num(e)) : 0);
  // An amount of zero (no creatures of the chosen type) still lets the ability be activated; it adds nothing (one empty option, not one per color)
  const bundles = (colors: ManaType[], n: number) => (n === 0 && colors.length ? [[]] : [...new Set(colors)].map((c) => Array<ManaType>(n).fill(c)));
  if (typeof add === "string") return [bundleOf(add)];
  if (add && typeof add === "object" && !Array.isArray(add)) {
    // engine 0.28.0 (605.1a): "Add {C}. If [condition], instead add one mana of any color" (Gemstone Caverns): the
    // condition is read as the ability resolves; without a reader (nothing to read it against) either may be added
    if ("if" in add) return read ? manaOptions(read.test(add.if) ? add.then : add.else, read) : [...manaOptions(add.then), ...manaOptions(add.else)];
    if ("anyColor" in add) return bundles(COLORS, amount(add.anyColor));
    if (Array.isArray(add.oneOf)) {
      const colors = (add.oneOf as string[]).flatMap((c) => (c === "chosen" ? (read?.chosenColor ? [read.chosenColor] : []) : [c as ManaType]));
      return bundles(colors, amount(add.amount));
    }
    if (add.commanderColors === true) return bundles(read ? read.commanderColors() : [], amount(add.amount));
    // 106.7 (engine 0.16.0): "one mana of any type (color) that a land you control (an opponent controls) could produce"
    if (add.landsCouldMake !== undefined) return bundles(landTypes(add, read), amount(add.amount));
    // engine 0.16.0: "one mana of any color among legendary creatures you control" (Mox Amber)
    if (add.colorsAmong !== undefined) return bundles(read ? read.colorsAmong(add.colorsAmong) : [], amount(add.amount));
    // engine 0.16.0: "for each color among permanents you control, add one mana of that color" (Bloom Tender): one bundle
    if (add.eachColorAmong !== undefined) return [read ? read.colorsAmong(add.eachColorAmong) : []];
    // 700.5 (engine 0.19.0): "Choose a color. Add an amount of mana of that color equal to your devotion to that
    // color" (Nykthos): one bundle per color, as many of it as the devotion; none at all adds nothing
    if (add.devotionColor === true) {
      const all = COLORS.map((c) => Array<ManaType>(amount({ devotion: c })).fill(c));
      const out = all.filter((b) => b.length > 0);
      return all.some((b) => b.length === 0) ? [...out, []] : out;
    }
    // engine 0.35.0: "Add N mana of different colors": every set of N different colors
    if (add.differentColors !== undefined) return distinctColorSets(amount(add.differentColors));
    // 106.1b: "in any combination of colors" / "{R}{R}, {R}{G}, or {G}{G}": every mix of the colors, n mana in all
    if (add.combination !== undefined) return combinations(add.combination === "any" ? COLORS : (add.combination as ManaType[]), amount(add.amount));
  }
  return [];
}

/** engine 0.35.0: every set of n different colors (WUBRG order kept). */
function distinctColorSets(n: number): ManaType[][] {
  if (n <= 0) return [[]];
  const out: ManaType[][] = [];
  const pick = (from: number, acc: ManaType[]) => {
    if (acc.length === n) return void out.push(acc);
    for (let i = from; i < COLORS.length; i++) pick(i + 1, [...acc, COLORS[i]]);
  };
  pick(0, []);
  return out;
}

/** engine 0.16.0: the mana a `landsCouldMake` add may be; `colorsOnly` leaves out colorless ("any color"). */
export function landTypes(add: JsonObject, read?: ManaReader): ManaType[] {
  const types = read ? read.landsCouldMake(add.landsCouldMake === "opponents" ? "opponents" : "you") : [];
  return add.colorsOnly === true ? types.filter((t) => t !== "C") : types;
}

/** Every multiset of n mana from the colors (most of the first color first). Capped, so a huge amount can't explode. */
export function combinations(colors: ManaType[], n: number): ManaType[][] {
  const cs = [...new Set(colors)];
  if (n <= 0) return [[]];
  const out: ManaType[][] = [];
  const walk = (from: number, left: number, acc: ManaType[]) => {
    if (out.length >= 500) return;
    if (left === 0) return void out.push(acc);
    for (let i = from; i < cs.length; i++) walk(i, left - 1, [...acc, cs[i]]);
  };
  walk(0, n, []);
  return out;
}

// ---------------------------------------------------------------- activated abilities

/** An activated ability ready to use: its zone, cost, targets, effect and timing. */
export type Activatable = {
  def: CardDef; // the card whose script holds the ability (its own, a copied original's, or a granted one's)
  face: number;
  index: number;
  kind: "activated" | "loyalty";
  zone: "battlefield" | "hand" | "graveyard" | "command"; // engine 0.33.0: command (commander ninjutsu, 702.49d)
  parts: CostPart[];
  loyalty?: number;
  /** 606.4, 107.3: a "−X" loyalty cost: X is chosen as it is activated and that many loyalty counters are removed. */
  loyaltyX?: boolean;
  targets?: Json;
  effect: Step[];
  /** 700.2: "Choose one —" on an activated ability (Koma); chosen as it is activated (602.2b, 601.2b). */
  modes?: Json;
  sorcery: boolean;
  oncePerTurn: boolean;
  from: string; // "activated", "loyalty", or the keyword that made it
  /** 602.5b: "Activate only if ..." */
  if?: Json;
  /** 601.2f: the ability costs this much generic mana less to activate (channel lands). */
  reduce?: Json;
  /** 106.6 (engine 0.28.0): only mana of this color (a letter, or "chosen": the source's chosen color) pays for it. */
  spendOnly?: string;
  /** 717.2a: a Class's level bar: activate only while the level is one less than this. */
  levelUp?: number;
  /** engine 0.18.0: the second ability of a keyword that has two (reconfigure's unattach). */
  part?: number;
  /** engine 0.26.0: a boast ability (702.142a): only if this creature attacked this turn, once a turn (twice with boastTwice). */
  boast?: boolean;
  /** 702.177a (engine 0.35.0): an exhaust ability, activated only once per object. */
  exhaust?: boolean;
};

/** Activated abilities among an object's abilities after layers (`chars(s, id).abilities`), in order. */
export function activatedAbilitiesOf(abilities: AbilityInstance[]): Activatable[] {
  return abilities.flatMap(({ ability, def, face, index }) => {
    return toActivatables(ability, def, face, index);
  });
}

/** The activated ability at a face and index of a card's script (an ability on the stack finds its effect here). */
export function activatableAt(def: GameObject["def"], face: number, index: number, part = 0): Activatable | null {
  const a = def.script?.faces[face]?.abilities[index];
  return a ? (toActivatables(a, def, face, index).find((x) => (x.part ?? 0) === part) ?? null) : null;
}

/**
 * The activated abilities one script ability stands for: one, none, or two for reconfigure (702.151a,
 * engine 0.18.0: "[Cost]: Attach this permanent to another target creature you control. Activate only as a
 * sorcery." and "[Cost]: Unattach this permanent. Activate only if this permanent is attached to a creature
 * and only as a sorcery.").
 */
function toActivatables(a: Ability, def: CardDef, face: number, index: number): Activatable[] {
  if (a.kind === "keyword" && a.keyword === "reconfigure") {
    const base = { def, face, index, kind: "activated" as const, zone: "battlefield" as const, parts: costParts(a.cost), sorcery: true, oncePerTurn: false, from: "reconfigure" };
    return [
      { ...base, targets: [{ id: "reconfigureTarget", select: { type: "creature", controller: "you", other: true } }], effect: [{ attach: { object: "self", to: "$reconfigureTarget" } }] },
      { ...base, part: 1, if: { exists: { is: { attachedTo: "self" }, type: "creature" } }, effect: [{ attach: { object: "self", to: "none" } }] },
    ];
  }
  if (a.kind === "keyword" && a.keyword === "ninjutsu") {
    // 702.49a (engine 0.33.0): "[Cost], Return an unblocked attacker you control to hand: Put this card onto the
    // battlefield from your hand tapped and attacking." 702.49d: commander ninjutsu works from the command zone too.
    // 702.49c: it attacks the player or permanent the returned creature was attacking ($paidReturnedTarget).
    const base = {
      def,
      face,
      index,
      kind: "activated" as const,
      parts: [...costParts(a.cost), { returnToHand: { select: { type: "creature", controller: "you", attacking: true, unblocked: true }, count: 1 } }],
      effect: [{ move: { object: "self", to: "battlefield", tapped: true, attacking: "$paidReturnedTarget" } }],
      sorcery: false,
      oncePerTurn: false,
      from: "ninjutsu",
    };
    return a.commander ? [{ ...base, zone: "hand" as const }, { ...base, part: 1, zone: "command" as const }] : [{ ...base, zone: "hand" as const }];
  }
  const one = toActivatable(a, def, face, index);
  return one ? [one] : [];
}

function toActivatable(a: Ability, def: CardDef, face: number, index: number): Activatable | null {
  const base = { def, face, index };
  if (a.kind === "activated") {
    return {
      ...base,
      kind: "activated",
      zone: (a.zone as Activatable["zone"]) ?? "battlefield",
      parts: costParts(a.cost),
      targets: a.targets,
      effect: (a.effect as Step[]) ?? [],
      ...(a.modes !== undefined ? { modes: a.modes } : {}),
      sorcery: a.timing === "sorcery",
      oncePerTurn: a.limit === "oncePerTurn",
      ...(a.limit === "exhaust" ? { exhaust: true } : {}),
      from: "activated",
      ...(a.if !== undefined ? { if: a.if } : {}),
      ...(a.reduce !== undefined ? { reduce: a.reduce } : {}),
      ...(a.spendOnly !== undefined ? { spendOnly: a.spendOnly as string } : {}),
    };
  } else if (a.kind === "loyalty") {
    // 606.3: sorcery timing, once per turn per planeswalker; the loyalty cost is part of the cost.
    return { ...base, kind: "loyalty", zone: "battlefield", parts: [], ...(a.loyalty === "-X" ? { loyalty: 0, loyaltyX: true } : { loyalty: a.loyalty as number }), targets: a.targets, effect: (a.effect as Step[]) ?? [], sorcery: true, oncePerTurn: false, from: "loyalty" };
  } else if (a.kind === "keyword") {
    const k = a.keyword;
    if (k === "cycling") {
      // 702.29a: "[Cost], Discard this card: Draw a card." Typecycling searches instead (702.29e).
      const effect: Step[] = a.search
        ? [
            { search: { player: "you", select: a.search, max: 1, reveal: true, as: "found" } },
            { move: { objects: "$found", to: "hand" } },
            { shuffle: { player: "you" } },
          ]
        : [{ draw: 1 }];
      return { ...base, kind: "activated", zone: "hand", parts: [...costParts(a.cost), { discard: { object: "self" } }], effect, sorcery: false, oncePerTurn: false, from: "cycling" };
    } else if (k === "boast") {
      // 702.142a: "[Cost]: [Effect]. Activate only if this creature attacked this turn and only once each turn."
      return { ...base, kind: "activated", zone: "battlefield", parts: costParts(a.cost), targets: a.targets, effect: (a.effect as Step[]) ?? [], sorcery: false, oncePerTurn: false, boast: true, from: "boast" };
    } else if (k === "equip") {
      // 702.6a: "[Cost]: Attach to target creature you control. Equip only as a sorcery."
      return {
        ...base,
        kind: "activated",
        zone: "battlefield",
        parts: costParts(a.cost),
        // engine 0.20.0: "Equip legendary creature {1}" (702.6a): `select` narrows what it can be attached to
        targets: [{ id: "equipTarget", select: { type: "creature", controller: "you", other: true, ...((a.select as JsonObject | undefined) ?? {}) } }],
        effect: [{ attach: { object: "self", to: "$equipTarget" } }],
        sorcery: true,
        oncePerTurn: false,
        from: "equip",
      };
    } else if (k === "eternalize") {
      // 702.129a (engine 0.20.0): "[Cost], Exile this card from your graveyard: Create a token that's a copy of it,
      // except it's a 4/4 black Zombie with no mana cost. Eternalize only as a sorcery." (707.9: the copy is of
      // the card as it last existed in the graveyard)
      return {
        ...base,
        kind: "activated",
        zone: "graveyard",
        parts: [...costParts(a.cost), { exile: { object: "self" } }],
        effect: [{ copy: { object: "$paidExiled", except: { power: 4, toughness: 4, colors: ["B"], addSubtypes: ["Zombie"], noManaCost: true } } }],
        sorcery: true,
        oncePerTurn: false,
        from: "eternalize",
      };
    } else if (k === "encore") {
      // 702.141a (engine 0.26.0): "[Cost], Exile this card from your graveyard: For each opponent, create a token
      // that's a copy of this card that attacks that opponent this turn if able. The tokens gain haste. Sacrifice
      // them at the beginning of the next end step. Activate only as a sorcery."
      return {
        ...base,
        kind: "activated",
        zone: "graveyard",
        parts: [...costParts(a.cost), { exile: { object: "self" } }],
        effect: [
          {
            forEach: {
              player: "opponent",
              as: "encoreFoe",
              do: [
                { copy: { object: "$paidExiled", as: "encoreToken" } },
                { continuous: { layer: "6", affects: "$encoreToken", do: { gainAbility: { keyword: "haste" } } } },
                { ruleEffect: { mustAttack: "$encoreToken", attackPlayer: "$encoreFoe", duration: "endOfTurn" } },
                { delayed: { when: { event: "beginStep", step: "end" }, effect: [{ sacrifice: "$encoreToken" }] } },
              ],
            },
          },
        ],
        sorcery: true,
        oncePerTurn: false,
        from: "encore",
      };
    } else if (k === "crew") {
      // 702.122a: "Tap any number of untapped creatures you control with total power N or more: This Vehicle
      // becomes an artifact creature until end of turn." The cost runs now; the type change is layer 4 (PR 4c).
      return {
        ...base,
        kind: "activated",
        zone: "battlefield",
        parts: [{ tapCreatures: { power: a.amount as Json } }],
        effect: [{ continuous: { layer: "4", affects: "self", do: { addTypes: ["artifact", "creature"] }, duration: "endOfTurn" } }],
        sorcery: false,
        oncePerTurn: false,
        from: "crew",
      };
    } else if (k === "monstrosity") {
      // 701.37a (engine 0.35.0): "[Cost]: Monstrosity N" = "If this permanent isn't monstrous, put N +1/+1 counters on it and it becomes monstrous."
      return { ...base, kind: "activated", zone: "battlefield", parts: costParts(a.cost), effect: [{ __monstrosity: { amount: a.amount as Json } }], sorcery: false, oncePerTurn: false, from: "monstrosity" };
    } else if (k === "saddle") {
      // 702.171a (engine 0.35.0): "Tap any number of other untapped creatures you control with total power N or greater:
      // This permanent becomes saddled until end of turn. Saddle only as a sorcery."
      return { ...base, kind: "activated", zone: "battlefield", parts: [{ tapCreatures: { power: a.amount as Json } }], effect: [{ __saddle: {} }], sorcery: true, oncePerTurn: false, from: "saddle" };
    } else if (k === "levelUp") {
      // 702.87a (engine 0.35.0): "[Cost]: Put a level counter on this permanent. Activate only as a sorcery."
      return { ...base, kind: "activated", zone: "battlefield", parts: costParts(a.cost), effect: [{ addCounters: { on: "self", kind: "level", amount: 1 } }], sorcery: true, oncePerTurn: false, from: "levelUp" };
    } else if (k === "embalm") {
      // 702.128a (engine 0.35.0): "[Cost], Exile this card from your graveyard: Create a token that's a copy of it, except
      // it's white and it's a Zombie in addition to its other types and has no mana cost. Embalm only as a sorcery."
      return {
        ...base,
        kind: "activated",
        zone: "graveyard",
        parts: [...costParts(a.cost), { exile: { object: "self" } }],
        effect: [{ copy: { object: "$paidExiled", except: { colors: ["W"], addSubtypes: ["Zombie"], noManaCost: true } } }],
        sorcery: true,
        oncePerTurn: false,
        from: "embalm",
      };
    } else if (k === "classLevel") {
      // 717.2a: "[Cost]: Level N" = "[Cost]: This Class's level becomes N. Activate only if this Class is level
      // N-1 and only as a sorcery."
      const level = a.to as number;
      return { ...base, kind: "activated", zone: "battlefield", parts: costParts(a.cost), effect: [{ __setLevel: { level } }], sorcery: true, oncePerTurn: false, from: "classLevel", levelUp: level };
    } else if (k === "station") {
      // 702.184a: "Tap another untapped creature you control: Put a number of charge counters on this permanent
      // equal to the tapped creature's power. Activate only as a sorcery."
      return {
        ...base,
        kind: "activated",
        zone: "battlefield",
        parts: [{ tapUntapped: { select: { type: "creature", other: true } } }],
        effect: [{ addCounters: { on: "self", kind: "charge", amount: { power: "$paidTapped" } } }],
        sorcery: true,
        oncePerTurn: false,
        from: "station",
      };
    }
  }
  return null;
}

/** The face's spell ability (608): what an instant or sorcery does, or a permanent spell's targets (Auras). */
export function spellAbility(o: GameObject, face: number): Ability | undefined {
  return o.def.script?.faces[face]?.abilities.find((a) => a.kind === "spell");
}

export function faceKeyword(o: GameObject, face: number, name: string): (Ability & { keyword: string }) | undefined {
  return o.def.script?.faces[face]?.abilities.find((a) => a.kind === "keyword" && a.keyword === name) as (Ability & { keyword: string }) | undefined;
}

export function costAbilities(o: GameObject, face: number): Ability[] {
  return o.def.script?.faces[face]?.abilities.filter((a) => a.kind === "cost") ?? [];
}

/** "This spell can't be countered": a static the engine reads straight from the spell's own printed text. */
export function cantBeCountered(abilities: AbilityInstance[]): boolean {
  return abilities.some(
    (a) =>
      a.ability.kind === "static" &&
      Array.isArray(a.ability.effects) &&
      (a.ability.effects as JsonObject[]).some((e) => !!e && typeof e === "object" && (e.ruleEffect as JsonObject | undefined)?.cantBeCountered === true),
  );
}

// ---------------------------------------------------------------- triggered abilities (603)

/** A triggered ability ready to watch for its event: a `triggered` ability, or a keyword that is one. */
export type TriggerDef = {
  def: CardDef; // the card whose script holds it
  face: number;
  index: number;
  when: JsonObject;
  if?: Json;
  effect: Step[];
  modes?: Json;
  targets?: Json;
  optional: boolean;
  /** Where its source must be for it to trigger (113.6): the battlefield unless the ability says otherwise. */
  zone: string;
  from: string; // "triggered", or the keyword that made it
  /** "This ability triggers only once each turn" (603.2h, 702.179d). */
  oncePerTurn?: boolean;
  /** engine 0.18.0: the second triggered ability of a keyword that has two (suspend, 702.62a). */
  part?: number;
};

const triggerCache = new WeakMap<GameObject["def"], TriggerDef[]>();

/** Every triggered ability on every face of a card's script (cached per card). */
export function triggeredAbilitiesOf(def: GameObject["def"]): TriggerDef[] {
  const hit = triggerCache.get(def);
  if (hit) return hit;
  const out: TriggerDef[] = [];
  (def.script?.faces ?? []).forEach((f, face) =>
    f.abilities.forEach((a, index) => {
      out.push(...toTriggers(a, def, face, index));
    }),
  );
  triggerCache.set(def, out);
  return out;
}

/** The triggered ability at a face and index (a triggered ability on the stack finds its text here). */
export function triggerAt(def: GameObject["def"], face: number, index: number, part = 0): TriggerDef | undefined {
  return triggeredAbilitiesOf(def).find((t) => t.face === face && t.index === index && (t.part ?? 0) === part);
}

/** The triggered abilities among an object's abilities after layers (`chars(s, id).abilities`). */
export function objectTriggers(abilities: AbilityInstance[]): TriggerDef[] {
  return abilities.flatMap(({ ability, def, face, index }) => toTriggers(ability, def, face, index));
}

/**
 * The triggered abilities one script ability stands for: one, none, or two for suspend (702.62a, engine
 * 0.18.0): "At the beginning of your upkeep, if this card is suspended, remove a time counter from it." and
 * "When the last time counter is removed from this card, if it's exiled, you may cast it without paying its
 * mana cost if able. If you can't, it remains exiled. If you cast a creature spell this way, it gains haste
 * until you lose control of the spell or the permanent it becomes." (702.62b: suspended = in exile, with
 * suspend, with a time counter.)
 */
function toTriggers(a: Ability, def: CardDef, face: number, index: number): TriggerDef[] {
  if (a.kind === "keyword" && a.keyword === "suspend") {
    const base = { def, face, index, optional: false, zone: "exile", from: "suspend" };
    return [
      { ...base, when: { event: "beginStep", step: "upkeep", player: "you" }, if: { exists: { is: "self", zone: "exile", with: { counter: "time" } } }, effect: [{ removeCounters: { on: "self", kind: "time", amount: 1 } }] },
      { ...base, part: 1, when: { event: "countersRemoved", object: "self", kind: "time", last: true }, if: { exists: { is: "self", zone: "exile" } }, effect: [{ castSpell: { objects: "self", free: true, gainsHaste: true } }] },
    ];
  }
  if (a.kind === "keyword" && a.keyword === "soulbond") {
    // 702.95a (engine 0.30.0): "When this creature enters, if you control both this creature and another creature and
    // both are unpaired, you may pair this creature with another unpaired creature you control for as long as both
    // remain creatures on the battlefield under your control" and "Whenever another creature you control enters, if
    // you control both it and this creature and both are unpaired, you may pair this creature with it ..."
    const base = { def, face, index, optional: false, zone: "battlefield", from: "soulbond" };
    const mate = { type: "creature", controller: "you", other: true, paired: false };
    return [
      {
        ...base,
        when: { event: "enters", object: "self" },
        if: { and: [{ exists: { is: "self", type: "creature", controller: "you", paired: false } }, { exists: mate }] },
        effect: [
          {
            may: {
              prompt: "Soulbond: pair this creature with another unpaired creature you control?",
              do: [{ choose: { select: mate, count: 1, prompt: "Choose the creature to pair with", as: "__sbm" } }, { __pair: { with: "$__sbm" } }],
            },
          },
        ],
      },
      {
        ...base,
        part: 1,
        when: { event: "enters", object: { type: "creature", controller: "you", other: true }, as: { object: "__sbo" } },
        if: { and: [{ exists: { is: "self", type: "creature", controller: "you", paired: false } }, { exists: { is: "$__sbo", type: "creature", controller: "you", paired: false } }] },
        effect: [{ may: { prompt: "Soulbond: pair this creature with the creature that entered?", do: [{ __pair: { with: "$__sbo" } }] } }],
      },
    ];
  }
  const one = toTrigger(a, def, face, index);
  return one ? [one] : [];
}

function toTrigger(a: Ability, def: CardDef, face: number, index: number): TriggerDef | null {
  const base = { def, face, index, optional: false };
  if (a.kind === "triggered") {
    const when = a.when as JsonObject;
    // "When you cast this spell" works from the stack (cascade, storm and their like).
    const castSelf = when.event === "cast" && when.object === "self";
    return {
      ...base,
      when,
      ...(a.if !== undefined ? { if: a.if } : {}),
      ...(a.limit === "oncePerTurn" ? { oncePerTurn: true } : {}),
      effect: (a.effect as Step[]) ?? [],
      ...(a.modes !== undefined ? { modes: a.modes } : {}),
      ...(a.targets !== undefined ? { targets: a.targets } : {}),
      optional: a.optional === true,
      zone: typeof a.zone === "string" ? a.zone : castSelf ? "stack" : "battlefield",
      from: "triggered",
    };
  }
  if (a.kind !== "keyword") return null;
  switch (a.keyword) {
    case "offspring":
      // 702.175a: "When this permanent enters, if its offspring cost was paid, create a token that's a copy of it, except it's 1/1."
      return { ...base, when: { event: "enters", object: "self" }, if: { castWith: "offspring" }, effect: [{ copy: { object: "self", except: { power: 1, toughness: 1 } } }], zone: "battlefield", from: "offspring" };
    case "gift":
      // 702.174b: on a permanent, "When this permanent enters, if its gift cost was paid, [effect]." (On an instant or
      // sorcery the gift happens as the spell resolves, before its other effects: engine.ts, 702.174j.)
      if (!isPermanentDef(def, face)) return null;
      return { ...base, when: { event: "enters", object: "self" }, if: { castWith: "gift" }, effect: [{ __gift: { gift: a.gift as string } }], zone: "battlefield", from: "gift" };
    case "evoke":
      // 702.74a: "When this permanent enters, if its evoke cost was paid, its controller sacrifices it."
      return { ...base, when: { event: "enters", object: "self" }, if: { castWith: "evoke" }, effect: [{ sacrifice: "self" }], zone: "battlefield", from: "evoke" };
    case "impending":
      // 702.176a (engine 0.25.0): "At the beginning of your end step, if this permanent's impending cost was paid and it
      // has a time counter on it, remove a time counter from it." (Its "not a creature" static is in layers.ts.)
      return {
        ...base,
        when: { event: "beginStep", step: "end", player: "you" },
        if: { and: [{ castWith: "impending" }, { exists: { is: "self", with: { counter: "time" } } }] },
        effect: [{ removeCounters: { on: "self", kind: "time", amount: 1 } }],
        zone: "battlefield",
        from: "impending",
      };
    case "miracle":
      // 702.94a (engine 0.25.0): "You may reveal this card from your hand as you draw it if it's the first card you've
      // drawn this turn. When you reveal this card this way, you may cast it by paying [cost] rather than its mana cost."
      // The reveal and the cast are one yes here: the trigger is asked about as it resolves (702.94b).
      return {
        ...base,
        when: { event: "draw", player: "you", object: "self", nth: 1 },
        effect: [{ may: { prompt: `Cast ${def.faces[face]?.name ?? "it"} for its miracle cost?`, do: [{ castSpell: { objects: "self", via: "miracle", optional: false } }] } }],
        zone: "hand",
        from: "miracle",
      };
    case "toSolve":
      // 720.3a (engine 0.28.0): "At the beginning of your end step, if [condition] and this Case is not solved, this Case becomes solved."
      return {
        ...base,
        when: { event: "beginStep", step: "end", player: "you" },
        if: { and: [a.if as Json, { not: { solved: "self" } }] },
        effect: [{ __solve: {} }],
        zone: "battlefield",
        from: "toSolve",
      };
    case "exert":
      // 701.43d (engine 0.23.0): "When you do, ...": triggers when it's exerted as it attacks (combat.ts)
      return { ...base, when: { event: "exerted", object: "self" }, effect: (a.effect as Step[]) ?? [], ...(a.targets !== undefined ? { targets: a.targets } : {}), zone: "battlefield", from: "exert" };
    case "landfall":
      // 207.2c ability word: "Whenever a land you control enters, ..."
      return { ...base, when: { event: "enters", object: { type: "land", controller: "you" } }, effect: (a.effect as Step[]) ?? [], ...(a.targets !== undefined ? { targets: a.targets } : {}), zone: "battlefield", from: "landfall" };
    case "ward":
      // 702.21a: "Whenever this permanent becomes the target of a spell or ability an opponent controls,
      // counter that spell or ability unless its controller pays [cost]."
      return {
        ...base,
        when: { event: "becomesTarget", object: "self", by: "opponent", as: { spell: "wardSpell" } },
        effect: [{ unless: { player: { controllerOf: "$wardSpell" }, pay: a.cost as Json, then: [{ counter: { object: "$wardSpell" } }] } }],
        zone: "battlefield",
        from: "ward",
      };
    case "cascade":
      // 702.85a: "When you cast this spell, exile cards from the top of your library until you exile a nonland
      // card whose mana value is less than this spell's. You may cast that card without paying its mana cost
      // if the resulting spell's mana value is less than this spell's. Then put all cards exiled this way that
      // weren't cast on the bottom of your library in a random order."
      return { ...base, when: { event: "cast", object: "self" }, effect: [{ __cascade: {} }], zone: "stack", from: "cascade" };
    case "myriad":
      // 702.116a: "Whenever this creature attacks, for each opponent other than defending player, you may create
      // a token that's a copy of this creature that's tapped and attacking that player or a planeswalker they
      // control. Exile the tokens at end of combat."
      return {
        ...base,
        when: { event: "attacks", object: "self" },
        effect: [
          {
            forEach: {
              player: "opponents",
              as: "myriadP",
              do: [
                {
                  if: { not: { samePlayer: ["$myriadP", "defending"] } },
                  then: [
                    {
                      may: {
                        prompt: "Myriad: create a token copy attacking that player?",
                        do: [
                          { copy: { object: "self", tapped: true, attacking: "$myriadP", as: "myriadTok" } },
                          { delayed: { when: { event: "beginStep", step: "endCombat" }, effect: [{ exile: "$myriadTok" }] } },
                        ],
                      },
                    },
                  ],
                },
              ],
            },
          },
        ],
        zone: "battlefield",
        from: "myriad",
      };
    case "annihilator":
      // 702.86a: "Whenever this creature attacks, defending player sacrifices N permanents."
      return { ...base, when: { event: "attacks", object: "self" }, effect: [{ sacrifice: { select: { kind: "permanent" }, count: a.amount as Json, player: "defending" } }], zone: "battlefield", from: "annihilator" };
    case "evolve": {
      // 702.100a (engine 0.24.0): "Whenever a creature you control enters, if that creature has greater power or
      // toughness than this creature, put a +1/+1 counter on this creature." The check is made again on
      // resolution (603.4), against the entering creature as it last existed if it left (702.100c).
      const bigger = { or: [{ compare: [{ power: "$__evo" }, ">", { power: "self" }] }, { compare: [{ toughness: "$__evo" }, ">", { toughness: "self" }] }] };
      return { ...base, when: { event: "enters", object: { type: "creature", controller: "you", not: { is: "self" } }, as: { object: "__evo" } }, if: bigger, effect: [{ addCounters: { kind: "+1/+1", amount: 1, on: "self" } }], zone: "battlefield", from: "evolve" };
    }
    case "exploit":
      // 702.110a (engine 0.33.0): "When this creature enters, you may sacrifice a creature." 702.110b: it "exploits" the
      // creature sacrificed this way (the internal __exploits step makes the event "exploits" triggers watch)
      return { ...base, when: { event: "enters", object: "self" }, effect: [{ sacrifice: { select: { type: "creature" }, count: { min: 0, max: 1 }, as: "__exploited" } }, { __exploits: "$__exploited" }], zone: "battlefield", from: "exploit" };
    case "dethrone":
      // 702.105a (engine 0.24.0): "Whenever this creature attacks the player with the most life or tied for most
      // life, put a +1/+1 counter on this creature."
      return { ...base, when: { event: "attacks", object: "self", as: { target: "__dtp" } }, if: { exists: { is: "$__dtp", kind: "player", mostLife: true } }, effect: [{ addCounters: { kind: "+1/+1", amount: 1, on: "self" } }], zone: "battlefield", from: "dethrone" };
    case "renown":
      // 702.112a (engine 0.37.0): "When this creature deals combat damage to a player, if it isn't renowned, put N +1/+1
      // counters on it and it becomes renowned." (selector marked: "renowned")
      return { ...base, when: { combat: true, event: "damage", source: "self", to: { kind: "player" } }, if: { exists: { is: "self", marked: { not: "renowned" } } }, effect: [{ __monstrosity: { amount: a.amount as Json, mark: "renowned" } }], zone: "battlefield", from: "renown" };
    case "afflict":
      // 702.130a (engine 0.24.0): "Whenever this creature becomes blocked, defending player loses N life."
      return { ...base, when: { event: "becomesBlocked", object: "self", as: { defender: "__afd" } }, effect: [{ loseLife: { amount: a.amount as Json, player: "$__afd" } }], zone: "battlefield", from: "afflict" };
    case "hideaway":
      // 702.75a (engine 0.18.0): "When this permanent enters, look at the top N cards of your library. Exile one of them
      // face down and put the rest on the bottom of your library in a random order." The exiled card is linked to the
      // permanent's other abilities as { linked: "hideaway" } (607.2a).
      return {
        ...base,
        when: { event: "enters", object: "self" },
        effect: [
          { look: { top: a.amount as Json, as: "__seen" } },
          { choose: { from: "$__seen", count: 1, prompt: "Choose a card to exile face down (hideaway)", as: "__hid" } },
          { exile: { objects: "$__hid", faceDown: true, as: "__hx" } },
          { link: { name: "hideaway", objects: "$__hx" } },
          { putOnBottom: { objects: { select: { is: "$__seen", zone: "library" } }, random: true } },
        ],
        zone: "battlefield",
        from: "hideaway",
      };
    case "firebending":
      // 702.189a (engine 0.18.0): "Whenever this creature attacks, add N {R}. Until end of combat, you don't lose this
      // mana as steps and phases end."
      return { ...base, when: { event: "attacks", object: "self" }, effect: [{ addMana: { mana: { oneOf: ["R"], amount: a.amount as Json }, lasts: "endOfCombat" } }], zone: "battlefield", from: "firebending" };
    case "madness":
      // 702.35a (engine 0.34.0): "When this card is exiled this way, its owner may cast it by paying [cost] rather than
      // paying its mana cost. If that player doesn't, they put this card into their graveyard." The exile is in
      // discardObject (replace.ts); only a discard puts a card into exile this way.
      return {
        ...base,
        when: { event: "discard", object: "self" },
        effect: [
          { may: { prompt: `Cast ${def.faces[face]?.name ?? "it"} for its madness cost? (otherwise it goes to your graveyard)`, do: [{ castSpell: { objects: "self", via: "madness", optional: false } }] } },
          // cast: "self" (the exiled card) no longer exists, so this does nothing; not cast: into the graveyard
          { move: { objects: "self", to: "graveyard" } },
        ],
        zone: "exile",
        from: "madness",
      };
    case "melee":
      // 702.121a (engine 0.34.0): "Whenever this creature attacks, it gets +1/+1 until end of turn for each opponent
      // you attacked with a creature this combat."
      return {
        ...base,
        when: { event: "attacks", object: "self" },
        effect: [{ continuous: { layer: "7c", affects: "self", do: { modifyPT: [{ opponentsAttacked: true }, { opponentsAttacked: true }] }, duration: "endOfTurn" } }],
        zone: "battlefield",
        from: "melee",
      };
    case "squad":
      // 702.157a (engine 0.35.0): "When this creature enters, if its squad cost was paid, create a token that's a copy of
      // it for each time its squad cost was paid."
      return {
        ...base,
        when: { event: "enters", object: "self" },
        if: { compare: [{ timesSquadPaid: true }, ">=", 1] },
        effect: [{ repeat: { times: { timesSquadPaid: true }, do: [{ copy: { object: "self" } }] } }],
        zone: "battlefield",
        from: "squad",
      };
    case "training":
      // 702.149a (engine 0.35.0): "Whenever this creature and at least one other creature with power greater than this
      // creature's power attack, put a +1/+1 counter on this creature."
      return {
        ...base,
        when: { event: "attacks", object: "self" },
        if: { exists: { type: "creature", attacking: true, other: true, power: { ">": { power: "self" } } } },
        effect: [{ addCounters: { kind: "+1/+1", amount: 1, on: "self" } }],
        zone: "battlefield",
        from: "training",
      };
    case "mentor":
      // 702.134a (engine 0.35.0): "Whenever this creature attacks, put a +1/+1 counter on target attacking creature with lesser power."
      return {
        ...base,
        when: { event: "attacks", object: "self" },
        targets: [{ id: "mentorT", select: { type: "creature", attacking: true, power: { "<": { power: "self" } } } }],
        effect: [{ addCounters: { kind: "+1/+1", amount: 1, on: "$mentorT" } }],
        zone: "battlefield",
        from: "mentor",
      };
    case "exalted":
      // 702.83a: "Whenever a creature you control attacks alone, that creature gets +1/+1 until end of turn."
      // Each instance triggers separately (702.83b).
      return {
        ...base,
        when: { event: "attacks", object: { type: "creature", controller: "you" }, alone: true, as: { object: "exaltedO" } },
        effect: [{ continuous: { layer: "7c", affects: "$exaltedO", do: { modifyPT: [1, 1] }, duration: "endOfTurn" } }],
        zone: "battlefield",
        from: "exalted",
      };
    case "undying":
    case "persist": {
      // 702.93a: "When this permanent is put into a graveyard from the battlefield, if it had no +1/+1 counters on
      // it, return it to the battlefield under its owner's control with a +1/+1 counter on it." 702.79a: persist,
      // the same with -1/-1 counters.
      const kind = a.keyword === "undying" ? "+1/+1" : "-1/-1";
      return {
        ...base,
        when: { event: "dies", object: "self", as: { object: "diedO" } },
        if: { compare: [{ counters: { on: "$diedO", kind } }, "==", 0] },
        effect: [
          { addReplacement: { replaces: { event: "enters", object: "self" }, with: { enterWithCounters: { kind, amount: 1 } }, uses: 1, duration: "endOfTurn" } },
          { returnToBattlefield: { objects: "self", underControlOf: { ownerOf: "self" } } },
        ],
        zone: "battlefield",
        from: a.keyword,
      };
    }
    // ---- engine 0.21.0
    case "extort":
      // 702.101a: "Whenever you cast a spell, you may pay {W/B}. If you do, each opponent loses 1 life and you gain
      // life equal to the total life lost this way." Each instance triggers separately (702.101b).
      return {
        ...base,
        when: { event: "cast", by: "you" },
        effect: [
          { unless: { player: "you", pay: "{W/B}", then: [], as: "__extorted" } },
          { if: "$__extorted", then: [{ loseLife: { amount: 1, players: "opponents", as: "__extortLost" } }, { gainLife: { amount: "$__extortLost" } }] },
        ],
        zone: "battlefield",
        from: "extort",
      };
    case "modular":
      // 702.43a: "When this permanent is put into a graveyard from the battlefield, you may put a +1/+1 counter on
      // target artifact creature for each +1/+1 counter on this permanent." (Its counters as it last existed.)
      return {
        ...base,
        when: { event: "zoneChange", from: "battlefield", to: "graveyard", object: "self", as: { object: "__modular" } },
        targets: [{ id: "__modularT", select: { zone: "battlefield", allOf: [{ type: "artifact" }, { type: "creature" }] } }], // engine 0.34.0: an artifact creature
        effect: [{ addCounters: { kind: "+1/+1", amount: { counters: { on: "$__modular", kind: "+1/+1" } }, on: "$__modularT" } }],
        optional: true,
        zone: "battlefield",
        from: "modular",
      };
    case "decayed":
      // 702.147a: "When this creature attacks, sacrifice it at end of combat." (The "can't block" part is in canBlock.)
      return {
        ...base,
        when: { event: "attacks", object: "self", as: { object: "__decayed" } },
        effect: [{ delayed: { when: { event: "beginStep", step: "endCombat" }, effect: [{ sacrifice: "$__decayed" }] } }],
        zone: "battlefield",
        from: "decayed",
      };
    case "mobilize":
      // 702.181a: "Whenever this creature attacks, create N 1/1 red Warrior creature tokens. Those tokens enter tapped
      // and attacking. Sacrifice them at the beginning of the next end step."
      return {
        ...base,
        when: { event: "attacks", object: "self" },
        effect: [
          { createToken: { token: { id: "Warrior", name: "Warrior", types: ["creature"], subtypes: ["Warrior"], colors: ["red"], pt: [1, 1] }, count: a.amount as Json, tapped: true, attacking: true, as: "__mobilized" } },
          { delayed: { when: { event: "beginStep", step: "end" }, effect: [{ sacrifice: "$__mobilized" }] } },
        ],
        zone: "battlefield",
        from: "mobilize",
      };
    case "cumulativeUpkeep":
      // 702.24a: "At the beginning of your upkeep, if this permanent is on the battlefield, put an age counter on this
      // permanent. Then you may pay [cost] for each age counter on it. If you don't, sacrifice it." 702.24b: each
      // instance counts every age counter as it resolves.
      return {
        ...base,
        when: { event: "beginStep", step: "upkeep", player: "you" },
        effect: [
          { addCounters: { kind: "age", amount: 1, on: "self" } },
          { unless: { player: "you", pay: a.cost as Json, times: { counters: { on: "self", kind: "age" } }, then: [{ sacrifice: "self" }] } },
        ],
        zone: "battlefield",
        from: "cumulativeUpkeep",
      };
    case "echo":
      // 702.30a: "At the beginning of your upkeep, if this permanent came under your control since the beginning of
      // your last upkeep, sacrifice it unless you pay [cost]."
      return {
        ...base,
        when: { event: "beginStep", step: "upkeep", player: "you" },
        if: { controlSinceUpkeep: "self" },
        effect: [{ unless: { player: "you", pay: a.cost as Json, then: [{ sacrifice: "self" }] } }],
        zone: "battlefield",
        from: "echo",
      };
    case "partner": {
      // 702.124j (engine 0.34.0): "Partner with [name]" also means "When this permanent enters, target player may search
      // their library for a card named [name], reveal it, put it into their hand, then shuffle."
      if (a.variant !== "with" || typeof a.with !== "string") return null;
      const name = a.with;
      return {
        ...base,
        when: { event: "enters", object: "self" },
        targets: [{ id: "__partnerP", select: { kind: "player" } }],
        effect: [{ may: { player: "$__partnerP", prompt: `Search your library for a card named ${name}?`, do: [{ search: { player: "$__partnerP", select: { kind: "card", named: name }, reveal: true, as: "__partnerFound" } }, { move: { objects: "$__partnerFound", to: "hand" } }, { shuffle: "$__partnerP" }] } }],
        zone: "battlefield",
        from: "partner",
      };
    }
    case "storm":
      // 702.40a: "When you cast this spell, copy it for each other spell that was cast before it this turn."
      // Copying a spell (707.10) arrives with PR 4c; until then the copies are a notYet event.
      return { ...base, when: { event: "cast", object: "self" }, effect: [{ copy: { object: "self", count: { stormCount: true } } }], zone: "stack", from: "storm" };
    default:
      return null;
  }
}

/** Is this face a permanent card (not an instant or sorcery)? */
function isPermanentDef(def: CardDef, face: number): boolean {
  const tl = def.faces[face]?.typeLine ?? "";
  return !/\b(Instant|Sorcery)\b/.test(tl);
}

/**
 * 702.174d-i (engine 0.16.0): what each gift gives the chosen player ("$__gift"). The engine binds the player
 * from the spell's or permanent's cast choices (`__gift` in run.ts).
 */
export function giftSteps(gift: string): Step[] {
  const p = "$__gift";
  switch (gift) {
    case "card":
      return [{ draw: { amount: 1, player: p } }];
    case "tappedFish":
      return [{ createToken: { token: "Fish", controller: p, tapped: true } }];
    case "food":
      return [{ createToken: { token: "Food", controller: p } }];
    case "treasure":
      return [{ createToken: { token: "Treasure", controller: p } }];
    case "octopus":
      return [{ createToken: { token: "Octopus", controller: p } }];
    case "extraTurn":
      return [{ extraTurn: p }];
    default:
      return [];
  }
}
