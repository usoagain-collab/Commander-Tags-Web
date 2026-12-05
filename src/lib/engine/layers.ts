// The layer system (613): every object's characteristics, worked out once per state (engine-design.md
// section 5). `chars` (chars.ts) is the only way in; this file does the work.
//
// How it runs, for one state:
//   1. Start each object from its printed face (613.1), with its printed abilities.
//   2. For each layer and sublayer in order (1, 2, 3, 4, 5, 6, 7a, 7b, 7c, 7d), gather the effects that apply
//      in it: static abilities of the objects that have them as of the result so far (611.3), effects from
//      resolved spells and abilities (`state.effects`, 611.2), characteristic-defining abilities (604.3),
//      and counters (613.4c, 613.1f keyword counters).
//   3. Apply them: characteristic-defining abilities first (613.3), then the rest in timestamp order (613.7),
//      except that an effect that depends on another waits until that one has applied (613.8). Dependency is
//      found by trial: apply the other effect to a scratch copy and see whether this one's existence, what it
//      applies to, or what it does changed (613.8a). In a loop, timestamps decide (613.8b). The order is
//      looked at again after each effect (613.8c).
//   4. An effect that started applying in one layer goes on in its later layers to the same objects, even if
//      the ability that made it was removed meanwhile (613.6; Humility and Opalescence).
//
// While the layers are worked out, selectors and numbers read characteristics through `chars` like everything
// else; `chars` answers from the table being built (`withView`), so "all creatures" in layer 6 means the
// objects that are creatures after layer 4.

import { printedFace } from "./cards";
import { activatedAbilitiesOf, printedAbilities } from "./lang/abilities";
import { KEYWORDS, LAYER_OF_DO } from "./lang/blocks";
import { charsOf, chosenOf, commanderColors, numberOf, objIds, refsOf, seatOf, selectAll, test, type EvalCtx } from "./lang/eval";
import type { Ability, Json, JsonObject } from "./lang/script-types";
import { LANGUAGE_VERSION } from "./lang/script-types";
import { manaValue } from "./mana";
import { pmapGet } from "./pmap";
import type { AbilityInstance, CardDef, Characteristics, Color, ContinuousEffect, GameObject, GameState, KeywordAbility, LayerName, ObjectId, Seat } from "./types";

export const LAYERS: LayerName[] = ["1", "2", "3", "4", "5", "6", "7a", "7b", "7c", "7d"];

// ---------------------------------------------------------------- type words

export const BASIC_LAND_TYPES = ["Plains", "Island", "Swamp", "Mountain", "Forest"];
/** 205.3i: every land type (the basic ones, then the rest, Nov 2026 rules). */
export const LAND_TYPES = [...BASIC_LAND_TYPES, "Cave", "Desert", "Gate", "Lair", "Locus", "Mine", "Planet", "Power-Plant", "Sphere", "Tower", "Town", "Urza's"];
/** Subtypes that are never creature types (205.3g-k, 205.3n), so "every creature type" doesn't include them. */
const ARTIFACT_TYPES = ["Attraction", "Blood", "Bobblehead", "Clue", "Contraption", "Equipment", "Food", "Fortification", "Gold", "Incubator", "Infinity", "Junk", "Lander", "Map", "Powerstone", "Spacecraft", "Stone", "Treasure", "Vehicle"];
const ENCHANTMENT_TYPES = ["Aura", "Background", "Cartouche", "Case", "Class", "Curse", "Plan", "Role", "Room", "Rune", "Saga", "Shard", "Shrine"];
const SPELL_TYPES = ["Adventure", "Arcane", "Chorus", "Lesson", "Omen", "Trap"];
const NON_CREATURE_SUBTYPES = new Set([...LAND_TYPES, ...ARTIFACT_TYPES, ...ENCHANTMENT_TYPES, ...SPELL_TYPES]);

/** The card types a subtype belongs to (205.3). Other words are creature or planeswalker types. */
function typesOfSubtype(t: string): string[] {
  if (LAND_TYPES.includes(t)) return ["Land"];
  if (ARTIFACT_TYPES.includes(t)) return ["Artifact"];
  if (ENCHANTMENT_TYPES.includes(t)) return ["Enchantment"];
  if (SPELL_TYPES.includes(t)) return ["Instant", "Sorcery"];
  return ["Creature", "Kindred", "Planeswalker"];
}

/** 205.1a: when a card type is removed, its subtypes go too, unless they also belong to a type it still has. */
function keepSubtypes(c: Characteristics, types: string[]): Characteristics {
  const subtypes = c.subtypes.filter((t) => typesOfSubtype(t).some((x) => types.includes(x)));
  const creatureLike = types.some((x) => x === "Creature" || x === "Kindred");
  return { ...c, types, subtypes, ...(c.allCreatureTypes && !creatureLike ? { allCreatureTypes: false } : {}) };
}

export const isCreatureType = (t: string) => !NON_CREATURE_SUBTYPES.has(t);
const cap = (w: string) => w.charAt(0).toUpperCase() + w.slice(1);
const capAll = (x: Json): string[] => (Array.isArray(x) ? x : [x]).map((w) => cap(String(w)));
const COLOR_CODE: Record<string, Color> = { white: "W", blue: "U", black: "B", red: "R", green: "G", W: "W", U: "U", B: "B", R: "R", G: "G" };
const colorsOf = (x: Json): Color[] => (Array.isArray(x) ? x : [x]).map((c) => COLOR_CODE[String(c)]).filter(Boolean);

// ---------------------------------------------------------------- an object before any effect

const num = (v: string | null): number | null => {
  if (v === null) return null;
  const n = parseInt(v, 10);
  return Number.isFinite(n) ? n : 0; // "*": its characteristic-defining ability sets it (layer 7a)
};

export const keywordsIn = (abilities: AbilityInstance[]): KeywordAbility[] =>
  abilities.filter((a) => a.ability.kind === "keyword").map((a) => a.ability as unknown as KeywordAbility);

/** 613.1: the object as printed (the face that counts, 712.8, 709.4), with its printed abilities. No counters yet. */
export function printedChars(o: GameObject): Characteristics {
  const f = printedFace(o);
  // 712.8e: a transformed permanent's mana value is its front face's.
  const costForValue = o.def.layout === "transform" ? o.def.faces[0].manaCost : f.manaCost;
  const abilities: AbilityInstance[] = printedAbilities(o).map(({ ability, face, index }) => ({ ability, def: o.def, face, index, key: `p:${face}:${index}`, printed: true }));
  // 310.12b (engine 0.32.0): a Siege has the intrinsic "When the last defense counter is removed from this permanent,
  // exile it, then you may cast it transformed without paying its mana cost."
  if (f.subtypes.includes("Siege") && f.types.includes("Battle") && !o.status.faceDown) abilities.push({ ability: SIEGE_TRIGGER, def: siegeDef(o.def, f.name), face: 0, index: 0, key: "i:siege", printed: false });
  // 702.62 (engine 0.37.0): a card in exile that was given suspend by an effect ("it gains suspend": Delay, Jhoira)
  if (o.zone === "exile" && o.marks?.includes("suspend") && !abilities.some((a) => a.ability.kind === "keyword" && (a.ability as { keyword?: string }).keyword === "suspend")) abilities.push({ ability: GRANTED_SUSPEND, def: GRANTED_SUSPEND_DEF, face: 0, index: 0, key: "i:suspend", printed: false });
  // 702.168a, 701.58a (engine 0.37.0): a disguised or cloaked face-down permanent has ward {2}
  if ((o.status.faceDown === "disguise" || o.status.faceDown === "cloak") && (o.zone === "battlefield" || o.zone === "stack")) abilities.push({ ability: FACE_DOWN_WARD, def: FACE_DOWN_WARD_DEF, face: 0, index: 0, key: "i:ward2", printed: false });
  return {
    name: f.name,
    manaCost: f.manaCost,
    manaValue: o.status.faceDown ? 0 : manaValue(costForValue) + stackX(o, costForValue),
    colors: f.colors,
    supertypes: f.supertypes,
    types: f.types,
    subtypes: f.subtypes,
    power: num(f.power),
    toughness: num(f.toughness),
    loyalty: num(f.loyalty),
    controller: o.controller,
    keywords: keywordsIn(abilities),
    abilities,
  };
}

/** 202.3e (engine 0.34.0): on the stack, X in a spell's mana cost counts as the value chosen for it (each {X} once). */
function stackX(o: GameObject, cost: string | null): number {
  if (o.zone !== "stack" || !cost || !o.castInfo?.x) return 0;
  const xs = (cost.match(/\{X\}/g) ?? []).length;
  return xs * o.castInfo.x;
}

/** 310.12b (engine 0.32.0): the Siege's intrinsic triggered ability. */
export const SIEGE_TRIGGER: Ability = {
  kind: "triggered",
  when: { event: "countersRemoved", object: "self", kind: "defense", last: true },
  effect: [{ move: { object: "self", to: "exile", as: "__siege" } }, { castSpell: { objects: "$__siege", free: true, transformed: true, prompt: "Cast it transformed without paying its mana cost? (310.12b)" } }],
};

const siegeDefs = new WeakMap<CardDef, CardDef>();
/** The intrinsic ability lives on its own small card definition (like a granted ability), named after the battle. */
const FACE_DOWN_WARD = { kind: "keyword", keyword: "ward", cost: "{2}" } as unknown as Ability;
const FACE_DOWN_WARD_DEF: CardDef = {
  oracleId: "face-down-ward",
  layout: "normal",
  faces: [{ name: "", manaCost: null, typeLine: "", supertypes: [], types: [], subtypes: [], oracleText: "", power: null, toughness: null, loyalty: null, defense: null, colors: [] }],
  script: { schema: LANGUAGE_VERSION, oracleId: "face-down-ward", name: "", faces: [{ abilities: [FACE_DOWN_WARD] }] },
};

const GRANTED_SUSPEND = { kind: "keyword", keyword: "suspend", count: 0, cost: "{0}" } as unknown as Ability;
const GRANTED_SUSPEND_DEF: CardDef = {
  oracleId: "granted-suspend",
  layout: "normal",
  faces: [{ name: "Suspend", manaCost: null, typeLine: "", supertypes: [], types: [], subtypes: [], oracleText: "", power: null, toughness: null, loyalty: null, defense: null, colors: [] }],
  script: { schema: LANGUAGE_VERSION, oracleId: "granted-suspend", name: "Suspend", faces: [{ abilities: [GRANTED_SUSPEND] }] },
};

function siegeDef(of: CardDef, name: string): CardDef {
  const hit = siegeDefs.get(of);
  if (hit) return hit;
  const def: CardDef = {
    oracleId: `siege:${of.oracleId}`,
    layout: "normal",
    faces: [{ name, manaCost: null, typeLine: "", supertypes: [], types: [], subtypes: [], oracleText: "", power: null, toughness: null, loyalty: null, defense: null, colors: [] }],
    script: { schema: LANGUAGE_VERSION, oracleId: `siege:${of.oracleId}`, name, faces: [{ abilities: [SIEGE_TRIGGER] }] },
  };
  siegeDefs.set(of, def);
  return def;
}

const PT_COUNTER = /^([+-]\d+)\/([+-]\d+)$/;

/** 613.1f: keyword counters (a flying counter gives flying, 122.1b). */
function withKeywordCounters(c: Characteristics, o: GameObject): Characteristics {
  const extra: AbilityInstance[] = [];
  for (const [kind, n] of Object.entries(o.counters)) {
    if (n <= 0 || !KEYWORDS[kind] || c.abilities.some((a) => a.key === `k:${kind}`)) continue;
    extra.push({ ability: { kind: "keyword", keyword: kind } as Ability, def: o.def, face: 0, index: -1, key: `k:${kind}`, printed: false });
  }
  // 701.60c (engine 0.35.0): a suspected creature has menace
  if (o.marks?.includes("suspected") && !c.abilities.some((a) => a.key === "k:suspected")) extra.push({ ability: { kind: "keyword", keyword: "menace" } as Ability, def: o.def, face: 0, index: -1, key: "k:suspected", printed: false });
  if (!extra.length) return c;
  const abilities = [...c.abilities, ...extra];
  return { ...c, abilities, keywords: keywordsIn(abilities) };
}

/** 613.4c: counters that change power and toughness (+1/+1, -1/-1, +1/+0 ...). */
function withPTCounters(c: Characteristics, o: GameObject): Characteristics {
  let dp = 0;
  let dt = 0;
  for (const [kind, n] of Object.entries(o.counters)) {
    const m = PT_COUNTER.exec(kind);
    if (!m || n <= 0) continue;
    dp += Number(m[1]) * n;
    dt += Number(m[2]) * n;
  }
  if (!dp && !dt) return c;
  return { ...c, power: c.power === null ? null : c.power + dp, toughness: c.toughness === null ? null : c.toughness + dt };
}

/** An object when no continuous effect touches it: printed values, then its counters. */
export function plainChars(o: GameObject): Characteristics {
  const p = printedChars(o);
  return withPTCounters(withKeywordCounters({ ...p, basePower: p.power, baseToughness: p.toughness }, o), o);
}

// ---------------------------------------------------------------- does a state need the layer system at all?

const defHasLayerAbilities = new WeakMap<CardDef, boolean>();

/** Does any face of this card have a static continuous effect or a characteristic-defining ability? */
export function hasLayerAbilities(def: CardDef): boolean {
  const hit = defHasLayerAbilities.get(def);
  if (hit !== undefined) return hit;
  const yes = (def.script?.faces ?? []).some((f) =>
    f.abilities.some((a) => a.kind === "cda" || (a.kind === "keyword" && (a.keyword === "changeling" || a.keyword === "devoid" || a.keyword === "reconfigure" || a.keyword === "impending" || a.keyword === "bestow")) || (a.kind === "static" && Array.isArray(a.effects) && (a.effects as JsonObject[]).some((e) => !!e && typeof e === "object" && "continuous" in e))),
  );
  defHasLayerAbilities.set(def, yes);
  return yes;
}

/** engine 0.15.0: does the card have a static ability that works from its owner's graveyard (Anger, Wonder)? */
const defGraveyardStatic = new WeakMap<CardDef, boolean>();
export function hasGraveyardStatic(def: CardDef): boolean {
  const hit = defGraveyardStatic.get(def);
  if (hit !== undefined) return hit;
  const yes = (def.script?.faces ?? []).some((f) => f.abilities.some((a) => a.kind === "static" && a.zone === "graveyard"));
  defGraveyardStatic.set(def, yes);
  return yes;
}

/**
 * The objects the layer system works on: everything on the battlefield and stack, and the command zone
 * (emblems); engine 0.15.0: also graveyard cards with a static ability that works there (113.6b).
 */
export function domainOf(s: GameState): ObjectId[] {
  const yards = s.seatOrder.flatMap((seat) => (s.zones.graveyard[seat] ?? []).filter((id) => { const o = pmapGet(s.objects, id); return !!o && hasGraveyardStatic(o.def); }));
  return [...s.zones.battlefield, ...s.zones.stack, ...s.zones.command, ...yards];
}

export function needsLayers(s: GameState): boolean {
  if (s.effects.some((e) => e.parts.some((p) => p.layer !== "rule") && !e.players)) return true;
  for (const id of domainOf(s)) {
    const o = pmapGet(s.objects, id);
    if (o && hasLayerAbilities(o.def)) return true;
  }
  return false;
}

// ---------------------------------------------------------------- the view selectors read while layers apply

type Table = Map<ObjectId, Characteristics>;
const views: { s: GameState; table: Table }[] = [];

/** The characteristic being built for `id` in `s`, while the layer system runs on `s`. */
export function viewing(s: GameState, id: ObjectId): Characteristics | undefined {
  for (let i = views.length - 1; i >= 0; i--) if (views[i].s === s) return views[i].table.get(id);
  return undefined;
}

export function isViewing(s: GameState): boolean {
  for (let i = views.length - 1; i >= 0; i--) if (views[i].s === s) return true;
  return false;
}

function withView<T>(s: GameState, table: Table, f: () => T): T {
  views.push({ s, table });
  try {
    return f();
  } finally {
    views.pop();
  }
}

// ---------------------------------------------------------------- effect parts

/** Splits a continuous effect's `do` into its layers (613.6): `{ addTypes, setBasePT }` is a layer 4 part and a 7b part. */
export function partsOf(c: JsonObject, cda = false): { layer: LayerName; op: string; arg: Json }[] {
  const given = c.layer === undefined ? undefined : String(c.layer);
  return Object.entries((c.do ?? {}) as JsonObject).map(([op, arg]) => {
    const allowed = LAYER_OF_DO[op] ?? [];
    let layer = (given && allowed.includes(given) ? given : allowed[0] ?? "6") as LayerName;
    if (op === "setBasePT") layer = cda ? "7a" : given === "7a" ? "7a" : "7b"; // 613.4a: only CDAs set P/T in 7a
    return { layer, op, arg };
  });
}

type Part = {
  effectKey: string; // 613.6: one effect, maybe in several layers
  order: number; // tie-break for equal timestamps: the order things were written
  layer: LayerName;
  op: string;
  arg: Json;
  affects: Json | undefined; // what it applies to ("self", a selector, a reference)
  fixed?: ObjectId[]; // 611.2c: set when it began
  ctx: EvalCtx;
  timestamp: number;
  cda: boolean;
  /** For a static ability: its source and the ability, which must still be there for it to exist (unless it started). */
  source?: ObjectId;
  abilityKey?: string;
  /** A static ability's "as long as ..." condition (611.3a, 604.1): the effect exists only while it is true. */
  cond?: Json;
  name: string;
};

type Plan = { exists: boolean; ids: ObjectId[]; args: Json };

const IMPENDING: Json = { exists: { is: "self", with: { counter: "time" } } };
/** 702.103 (engine 0.30.0): a bestowed Aura spell, or a permanent with bestow that is attached to something. */
export function isBestowed(o: GameObject): boolean {
  if (o.zone === "stack") return o.castInfo?.via === "bestow" && !o.castInfo.bestowFailed;
  return o.zone === "battlefield" && o.attachedTo !== null;
}

const RECONFIGURED: Json = { exists: { is: { attachedTo: "self" }, type: "creature" } };

/** Every effect part that could apply, as of the table so far: static abilities and CDAs, then resolved effects. */
function gather(s: GameState, table: Table, domain: ObjectId[]): Part[] {
  const out: Part[] = [];
  let order = 0;
  for (const id of domain) {
    const o = pmapGet(s.objects, id);
    const c = table.get(id);
    if (!o || !c || o.ability) continue;
    // Static abilities work on the battlefield (611.3b); an emblem's in the command zone (114.4). CDAs work everywhere (604.3).
    const staticsWork = (o.zone === "battlefield" && !o.status.phasedOut) || (o.zone === "command" && o.def.layout === "emblem");
    const yard = o.zone === "graveyard"; // 113.6b: only abilities that say they work there
    const ctx: EvalCtx = { controller: o.zone === "battlefield" || o.zone === "stack" ? c.controller : o.owner, self: id, vars: {}, x: 0, castWith: [] };
    for (const inst of c.abilities) {
      const a = inst.ability;
      if (a.kind === "cda" || (a.kind === "keyword" && (a.keyword === "changeling" || a.keyword === "devoid"))) {
        // 702.73a: changeling is a characteristic-defining ability, "this object is every creature type";
        // 702.114a (engine 0.37.0): devoid, "this object is colorless"
        const cda = a.kind === "cda" ? a.do : a.keyword === "devoid" ? { setColors: [] } : { allCreatureTypes: true };
        for (const p of partsOf({ do: cda } as JsonObject, true)) {
          out.push({ effectKey: `a${id}|${inst.key}`, order: order++, ...p, affects: "self", ctx, timestamp: -1, cda: true, source: id, abilityKey: inst.key, name: c.name });
        }
      } else if (a.kind === "keyword" && a.keyword === "reconfigure" && staticsWork) {
        // 702.151b (engine 0.18.0): attached to a creature, an Equipment with reconfigure stops being a creature
        out.push({ effectKey: `s${id}|${inst.key}`, order: order++, layer: "4", op: "removeTypes", arg: ["creature"], affects: "self", ctx, timestamp: o.timestamp, cda: false, source: id, abilityKey: inst.key, cond: RECONFIGURED, name: c.name });
      } else if (a.kind === "keyword" && a.keyword === "bestow" && isBestowed(o)) {
        // 702.103b, 702.103d (engine 0.30.0): a bestowed spell, or the permanent while it is attached, is an Aura
        // enchantment with enchant creature and not a creature (it loses its creature types too, 205.1b)
        const base = { effectKey: `s${id}|${inst.key}`, affects: "self" as Json, ctx, timestamp: o.timestamp, cda: false, source: id, abilityKey: inst.key, name: c.name };
        out.push({ ...base, order: order++, layer: "4", op: "removeTypes", arg: ["creature"] });
        out.push({ ...base, order: order++, layer: "4", op: "addSubtypes", arg: ["Aura"] });
        out.push({ ...base, order: order++, layer: "6", op: "gainAbility", arg: [{ keyword: "enchant", select: { type: "creature" } }] });
      } else if (a.kind === "keyword" && a.keyword === "impending" && staticsWork && o.castInfo?.via === "impending") {
        // 702.176a (engine 0.25.0): "As long as this permanent's impending cost was paid and it has a time counter on it, it's not a creature"
        out.push({ effectKey: `s${id}|${inst.key}`, order: order++, layer: "4", op: "removeTypes", arg: ["creature"], affects: "self", ctx, timestamp: o.timestamp, cda: false, source: id, abilityKey: inst.key, cond: IMPENDING, name: c.name });
      } else if (a.kind === "static" && (yard ? a.zone === "graveyard" : staticsWork && a.zone !== "graveyard") && Array.isArray(a.effects)) {
        (a.effects as JsonObject[]).forEach((e) => {
          if (!e || typeof e !== "object" || !("continuous" in e)) return;
          const cont = e.continuous as JsonObject;
          if (cont.player !== undefined) return; // 613.10: effects on players come after objects
          for (const p of partsOf(cont)) {
            out.push({ effectKey: `s${id}|${inst.key}`, order: order++, ...p, affects: cont.affects, ctx, timestamp: o.timestamp, cda: false, source: id, abilityKey: inst.key, ...(a.if !== undefined ? { cond: a.if } : {}), name: c.name });
          }
        });
      }
    }
  }
  for (const e of s.effects) {
    if (e.players) continue;
    if (e.whileExists !== undefined && !pmapGet(s.objects, e.whileExists)) continue; // 611.2b
    const ctx: EvalCtx = { controller: e.controller, self: e.source, vars: e.vars, x: 0, castWith: [] };
    e.parts.forEach((p) => {
      if (p.layer === "rule") return;
      out.push({ effectKey: `e${e.id}`, order: order++, layer: p.layer, op: p.op, arg: p.arg, affects: e.affects, ...(e.objects ? { fixed: e.objects } : {}), ctx, timestamp: e.timestamp, cda: false, name: e.name });
    });
  }
  return out;
}

const REF_KEYS = ["select", "minus", "union", "topOf", "follow", "attachedTo", "first", "linked", "sourceOf"];

/** What `affects` names: "self", a reference ("$x", { attachedTo: self }, { select }), or a bare selector. */
export function affectedNow(s: GameState, ctx: EvalCtx, affects: Json | undefined): ObjectId[] {
  if (affects === undefined || affects === null) return [];
  const isRef = typeof affects === "string" || Array.isArray(affects) || (typeof affects === "object" && Object.keys(affects).some((k) => REF_KEYS.includes(k)));
  const refs = isRef ? refsOf(s, ctx, affects) : selectAll(s, ctx, affects);
  return objIds(refs).filter((id) => pmapGet(s.objects, id));
}

type Started = Map<string, { parts: Part[]; sets: Map<string, ObjectId[]> }>;

function plan(s: GameState, table: Table, started: Started, sources: Set<ObjectId>, part: Part): Plan {
  return withView(s, table, () => {
    const st = started.get(part.effectKey);
    if (!st && part.abilityKey !== undefined) {
      // A static ability's effect exists while its source has the ability (611.3b, 613.8a "existence").
      const c = table.get(part.source!);
      if (!c || !(part.cda || sources.has(part.source!)) || !c.abilities.some((a) => a.key === part.abilityKey)) return { exists: false, ids: [], args: null };
      // 611.3a: "as long as ...": checked against the table so far, so a dependency on it is found by trial (613.8)
      if (part.cond !== undefined && !test(s, part.ctx, part.cond)) return { exists: false, ids: [], args: null };
    }
    const affKey = JSON.stringify(part.affects ?? null);
    const ids = part.fixed ?? st?.sets.get(affKey) ?? (part.cda ? [part.source!] : affectedNow(s, part.ctx, part.affects));
    return { exists: true, ids, args: evalArgs(s, table, part) };
  });
}

/** A part's arguments worked out now: numbers (611.2d for resolved effects is done when they're made), players, copied objects. */
function evalArgs(s: GameState, table: Table, part: Part): Json {
  const { op, arg, ctx } = part;
  switch (op) {
    case "setBasePT":
    case "modifyPT": {
      const [p, t] = Array.isArray(arg) ? arg : [arg, arg];
      return [p === null || p === undefined ? null : numberOf(s, ctx, p), t === null || t === undefined ? null : numberOf(s, ctx, t)];
    }
    case "setController":
      return typeof arg === "number" ? arg : seatOf(s, ctx, arg === true ? "you" : arg);
    case "copyOf": {
      if (isSnapshot(arg)) return arg; // fixed as the effect began (707.2, a resolved copy effect)
      const id = objIds(refsOf(s, ctx, copyTarget(arg)))[0];
      if (id === undefined) return null;
      const c = table.get(id) ?? charsOf(s, id);
      // The fingerprint is how dependency sees "what it does" change (another copy effect on the original first).
      return c ? [id, `${c.name}|${c.types.join(",")}|${c.subtypes.join(",")}|${c.power}/${c.toughness}|${c.abilities.map((a) => a.key).join(",")}`] : null;
    }
    case "gainActivatedOf": {
      // engine 0.23.0: whose activated abilities it gains, and which ones (the keys show "what it does" changing, 613.8)
      return affectedNow(s, ctx, arg).map((id) => [id, ...activatedOf(lookAt(s, table, id)).map((a) => a.key)]);
    }
    default:
      return arg;
  }
}

/** An object's characteristics while the table is being built: from the table, else as printed (a card in exile). */
function lookAt(s: GameState, table: Table, id: ObjectId): Characteristics | undefined {
  const hit = table.get(id);
  if (hit) return hit;
  const o = pmapGet(s.objects, id);
  return o ? printedChars(o) : undefined;
}

/** The activated abilities (mana abilities included) among an object's abilities that work on the battlefield (602.1, 605.1a). */
function activatedOf(c: Characteristics | null | undefined): AbilityInstance[] {
  if (!c) return [];
  return c.abilities.filter((a) => (a.ability.kind === "mana" ? ((a.ability.zone as string | undefined) ?? "battlefield") === "battlefield" : activatedAbilitiesOf([a]).some((x) => x.zone === "battlefield")));
}

const fingerprint = (p: Plan) => (p.exists ? JSON.stringify([p.ids, p.args]) : "-");

// ---------------------------------------------------------------- applying one part

const grantedDefs = new WeakMap<object, CardDef>();

const outsideCache = new Map<string, Ability>();

/**
 * 903.4, 702.16a (engine 0.27.0): "protection from each color that's not in your commander's color identity"
 * (Commander's Plate): "your" is the controller of the effect's source; with no commander that is every color (903.4f).
 * The resolved ability is kept per color set, so the granted ability stays the same object from one derive to the next.
 */
function outsideCommander(s: GameState, seat: Seat, a: Ability): Ability {
  if (a.kind !== "keyword" || a.keyword !== "protection" || a.from !== "outsideCommanderColors") return a;
  const have = commanderColors(s, seat);
  const from = (["W", "U", "B", "R", "G"] as Color[]).filter((c) => !have.includes(c));
  const key = `${JSON.stringify(a)}|${from.join("")}`;
  let hit = outsideCache.get(key);
  if (!hit) {
    hit = { ...a, from } as Ability;
    outsideCache.set(key, hit);
  }
  return hit;
}

/** A made-up card that holds one granted ability, so the ability can be found on the stack like any other. */
function grantDef(ability: Ability, name: string): CardDef {
  const hit = grantedDefs.get(ability);
  if (hit) return hit;
  const def: CardDef = {
    oracleId: `granted:${name}`,
    layout: "normal",
    faces: [{ name, manaCost: null, typeLine: "", supertypes: [], types: [], subtypes: [], oracleText: "", power: null, toughness: null, loyalty: null, defense: null, colors: [] }],
    script: { schema: LANGUAGE_VERSION, oracleId: `granted:${name}`, name, faces: [{ abilities: [ability] }] },
  };
  grantedDefs.set(ability, def);
  return def;
}

const abilityList = (arg: Json): Ability[] =>
  (Array.isArray(arg) ? arg : [arg]).filter((x): x is JsonObject => !!x && typeof x === "object" && !Array.isArray(x)).map((x) => ("kind" in x ? (x as Ability) : ({ kind: "keyword", ...x } as Ability)));

const keywordNames = (arg: Json): string[] =>
  (Array.isArray(arg) ? arg : [arg]).map((x) => (x && typeof x === "object" && !Array.isArray(x) ? String((x as JsonObject).keyword) : String(x)));

const withAbilities = (c: Characteristics, abilities: AbilityInstance[]): Characteristics => ({ ...c, abilities, keywords: keywordsIn(abilities) });

function applyOp(s: GameState, table: Table, part: Part, args: Json, c: Characteristics, self?: ObjectId): Characteristics {
  const arg = args;
  switch (part.op) {
    // ---- layer 1 (707.2: the copiable values of the original, after its own copy effects)
    case "copyOf": {
      const src = isSnapshot(arg) ? (arg.copy as unknown as Characteristics) : Array.isArray(arg) ? table.get(arg[0] as number) ?? charsOf(s, arg[0] as number) : undefined;
      if (!src) return c;
      const copied: Characteristics = {
        ...c,
        name: src.name,
        manaCost: src.manaCost,
        manaValue: src.manaValue,
        colors: src.colors,
        supertypes: src.supertypes,
        types: src.types,
        subtypes: src.subtypes,
        power: src.power,
        toughness: src.toughness,
        loyalty: src.loyalty,
        allCreatureTypes: src.allCreatureTypes,
        ...{ abilities: src.abilities.filter((a) => a.printed).map((a) => ({ ...a, key: `c${a.key}` })) },
        keywords: keywordsIn(src.abilities.filter((a) => a.printed)),
      };
      // 707.9b: "except ..." changes are part of the copiable values (a copy of this copy keeps them)
      return isSnapshot(arg) && arg.except ? copyExcept(copied, arg.except as JsonObject, part.name) : copied;
    }
    // ---- layer 2
    case "setController":
      return typeof arg === "number" ? { ...c, controller: arg as Seat } : c;
    // ---- layer 3 (612.2: color words and type words, in rules text and the type line)
    case "changeText": {
      const { from, to } = (arg ?? {}) as { from?: string; to?: string };
      if (!from || !to) return c;
      const swap = (x: string) => (x.toLowerCase() === from.toLowerCase() ? (x[0] === x[0].toUpperCase() ? cap(to) : to.toLowerCase()) : x);
      const deep = (j: Json): Json => (typeof j === "string" ? swap(j) : Array.isArray(j) ? j.map(deep) : j && typeof j === "object" ? Object.fromEntries(Object.entries(j).map(([k, v]) => [k, deep(v)])) : j);
      return withAbilities({ ...c, subtypes: c.subtypes.map(swap) }, c.abilities.map((a) => (a.printed ? { ...a, ability: deep(a.ability) as Ability } : a)));
    }
    // engine 0.22.0: "named Legitimate Businessperson" (Witness Protection). A name change that isn't a copy effect
    // has no layer of its own in 613.1; it is applied with the text changes, after copy effects (layer 1).
    case "setName":
      return typeof arg === "string" ? { ...c, name: arg } : c;
    // ---- layer 4
    case "addTypes":
      return { ...c, types: [...new Set([...c.types, ...capAll(arg)])] };
    case "removeTypes": {
      const drop = capAll(arg);
      return keepSubtypes(c, c.types.filter((t) => !drop.includes(t)));
    }
    case "setTypes":
      // 205.1a: the new types replace the old ones; instant and sorcery stay
      return keepSubtypes(c, [...new Set([...capAll(arg), ...c.types.filter((t) => t === "Instant" || t === "Sorcery")])]);
    case "addSupertypes":
      return { ...c, supertypes: [...new Set([...c.supertypes, ...capAll(arg)])] };
    case "removeSupertypes": {
      const drop = capAll(arg);
      return { ...c, supertypes: c.supertypes.filter((t) => !drop.includes(t)) };
    }
    case "addSubtypes": {
      // engine 0.17.0, 607.2d: { chosenType: true }: "is the chosen type in addition to its other types"
      if (arg && typeof arg === "object" && !Array.isArray(arg) && (arg as JsonObject).chosenType === true) {
        const t = chosenOf(s, part.ctx.self)?.creatureType;
        return t ? { ...c, subtypes: [...new Set([...c.subtypes, t])] } : c;
      }
      // engine 0.20.0: { chosenOption: true }: "is the chosen [basic land] type" (Multiversal Passage, choose { option })
      if (arg && typeof arg === "object" && !Array.isArray(arg) && (arg as JsonObject).chosenOption === true) {
        const t = chosenOf(s, part.ctx.self)?.option;
        return t ? { ...c, subtypes: [...new Set([...c.subtypes, t])] } : c;
      }
      const words = capAll(arg).flatMap((w) => (w === "AllLandTypes" ? LAND_TYPES : [w]));
      const all = capAll(arg).includes("AllCreatureTypes");
      return { ...c, subtypes: [...new Set([...c.subtypes, ...words.filter((w) => w !== "AllCreatureTypes")])], ...(all ? { allCreatureTypes: true } : {}) };
    }
    case "removeSubtypes": {
      const drop = capAll(arg);
      return { ...c, subtypes: c.subtypes.filter((t) => !drop.includes(t)) };
    }
    case "allCreatureTypes":
      return { ...c, allCreatureTypes: arg !== false };
    case "allLandTypes":
      return { ...c, subtypes: [...new Set([...c.subtypes, ...LAND_TYPES])] };
    case "setCreatureTypes":
      // "is a Treefolk": it loses its other creature types (205.1b).
      return { ...c, subtypes: [...c.subtypes.filter((t) => !isCreatureType(t)), ...capAll(arg)], allCreatureTypes: false };
    case "setLandSubtypes": {
      // 305.7: it loses its old land types and every ability from its rules text, and gets the new types'
      // mana abilities (305.6, worked out from the subtypes when mana is asked for).
      const kept = c.subtypes.filter((t) => !LAND_TYPES.includes(t));
      return withAbilities({ ...c, subtypes: [...kept, ...capAll(arg)] }, c.abilities.filter((a) => !a.printed));
    }
    // ---- layer 5
    case "setColors":
      return { ...c, colors: colorsOf(arg) };
    case "addColors":
      return { ...c, colors: [...new Set([...c.colors, ...colorsOf(arg)])] };
    // ---- layer 6
    case "gainAbility": {
      const add = abilityList(arg).map((a) => outsideCommander(s, part.ctx.controller, a)).map(
        (ability, j): AbilityInstance => ({ ability, def: grantDef(ability, part.name), face: 0, index: 0, key: `g${part.effectKey}#${part.order}:${j}`, printed: false }),
      );
      const fresh = add.filter((a) => !c.abilities.some((x) => x.key === a.key));
      return fresh.length ? withAbilities(c, [...c.abilities, ...fresh]) : c;
    }
    case "gainActivatedOf": {
      // engine 0.23.0, 613.1f: "has all activated abilities of ..." (Marvin, Drana and Linvala, Agatha's Soul Cauldron).
      // Each copy keeps where its text lives (the other object's card), so on the stack it works like that ability
      // with this object as its source (113.7a, 602.2a).
      const add: AbilityInstance[] = [];
      for (const entry of (Array.isArray(arg) ? arg : []) as Json[]) {
        const id = Array.isArray(entry) ? (entry[0] as number) : undefined;
        if (id === undefined || id === self) continue;
        for (const a of activatedOf(lookAt(s, table, id))) {
          const key = `a${part.effectKey}#${part.order}:${id}:${a.key}`;
          if (!c.abilities.some((x) => x.key === key) && !add.some((x) => x.key === key)) add.push({ ...a, key, printed: false });
        }
      }
      return add.length ? withAbilities(c, [...c.abilities, ...add]) : c;
    }
    // cantHave removes like removeAbility, but derive runs it after every
    // other layer-6 part, so a later grant can't bring the keyword back.
    case "removeAbility":
    case "cantHave": {
      const names = keywordNames(arg);
      return withAbilities(c, c.abilities.filter((a) => !(a.ability.kind === "keyword" && names.includes(String(a.ability.keyword)))));
    }
    case "removeAllAbilities":
      return arg === false ? c : withAbilities(c, []);
    // ---- layer 7
    case "setBasePT": {
      const [p, t] = arg as [number | null, number | null];
      return { ...c, power: p === null ? c.power : p, toughness: t === null ? c.toughness : t };
    }
    case "modifyPT": {
      const [p, t] = arg as [number | null, number | null];
      return { ...c, power: (c.power ?? 0) + (p ?? 0), toughness: (c.toughness ?? 0) + (t ?? 0) };
    }
    case "switchPT":
      return { ...c, power: c.toughness, toughness: c.power };
    default:
      return c;
  }
}

function applyPart(s: GameState, table: Table, part: Part, p: Plan, base: (id: ObjectId) => Characteristics | undefined): Table {
  if (!p.exists || !p.ids.length) return table;
  const next = new Map(table);
  // "each equal to its mana value" (Opalescence, March of the Machines): `$each` is the object being changed.
  const perObject = (part.op === "setBasePT" || part.op === "modifyPT") && JSON.stringify(part.arg ?? null).includes('"$each"');
  for (const id of p.ids) {
    const c = next.get(id) ?? base(id);
    if (!c) continue;
    const args = perObject ? withView(s, next, () => evalArgs(s, next, { ...part, ctx: { ...part.ctx, vars: { ...part.ctx.vars, each: [{ o: id }] } } })) : p.args;
    next.set(id, applyOp(s, next, part, args, c, id));
  }
  return next;
}

// ---------------------------------------------------------------- the whole thing

const byTime = (a: Part, b: Part) => a.timestamp - b.timestamp || a.order - b.order;

/** Can this part's existence, objects or arguments change during a layer? (A fixed, literal one can't depend on anything.) */
const dynamic = (p: Part) => p.abilityKey !== undefined || !p.fixed || (p.op === "copyOf" && !isSnapshot(p.arg)) || (p.op !== "copyOf" && JSON.stringify(p.arg ?? null).includes("{"));

/** A copy effect's original: `$orig`, or `{ of: $orig, except }` (707.9). */
export const copyTarget = (arg: Json): Json => (arg && typeof arg === "object" && !Array.isArray(arg) && "of" in arg ? (arg.of as Json) : arg);

/**
 * 707.9a-b: a copy effect "except ...": the changes become part of what is copied. `except` holds `name`,
 * `legendary` (true adds the supertype, false removes it), `addTypes`, `addSubtypes`, `creatureTypes`
 * (replaces the creature types), `colors`, `power`, `toughness` (numbers, fixed as the effect began) and
 * `abilities` (added as if printed, 707.9b, so they are copied too).
 */
function copyExcept(c: Characteristics, x: JsonObject, name: string): Characteristics {
  let out: Characteristics = { ...c };
  if (typeof x.name === "string") out.name = x.name;
  // engine 0.20.0, 702.129a: "with no mana cost" (eternalize, embalm-like copies): its mana value becomes 0 (202.3b)
  if (x.noManaCost === true) out = { ...out, manaCost: null, manaValue: 0 };
  if (x.legendary === false) out.supertypes = out.supertypes.filter((t) => t !== "Legendary");
  if (x.legendary === true && !out.supertypes.includes("Legendary")) out.supertypes = [...out.supertypes, "Legendary"];
  if (Array.isArray(x.addTypes)) out.types = [...new Set([...out.types, ...capAll(x.addTypes)])];
  if (Array.isArray(x.creatureTypes)) out = { ...out, subtypes: [...out.subtypes.filter((t) => !isCreatureType(t)), ...capAll(x.creatureTypes)], allCreatureTypes: false };
  if (Array.isArray(x.addSubtypes)) out.subtypes = [...new Set([...out.subtypes, ...capAll(x.addSubtypes)])];
  if (Array.isArray(x.colors)) out.colors = x.colors as Characteristics["colors"];
  if (typeof x.power === "number") out.power = x.power;
  if (typeof x.toughness === "number") out.toughness = x.toughness;
  if (x.abilities !== undefined) {
    const add = abilityList(x.abilities).map((ability, j): AbilityInstance => ({ ability, def: grantDef(ability, name), face: 0, index: 0, key: `x${j}`, printed: true }));
    out = withAbilities(out, [...out.abilities, ...add.filter((a) => !out.abilities.some((b) => b.key === a.key))]);
  }
  return out;
}

const isSnapshot = (arg: Json): arg is JsonObject => !!arg && typeof arg === "object" && !Array.isArray(arg) && "copy" in arg;

/**
 * 707.2: the copiable values of object `id` now: its printed values after copy effects (layer 1) and nothing
 * else. A resolved copy effect keeps these, so the copy stays as it was if the original changes or leaves.
 */
export function copiableValues(s: GameState, id: ObjectId): JsonObject | null {
  const domain = domainOf(s);
  const c = derive(s, domain.includes(id) ? domain : [...domain, id], undefined, "1").get(id);
  if (!c) return null;
  const { controller: _c, ...rest } = c;
  void _c;
  return { copy: rest as unknown as Json };
}

/**
 * Every object's characteristics in `s` for the objects in `domain` (613). Objects outside the domain that an
 * effect reaches are added as it reaches them. `onlyCda`: work out just this object's own CDAs (an object in
 * a library or graveyard, 604.3).
 */
/** How many times the full layer system has run (for the cache benchmark: once per state read). */
export const layerStats = { derives: 0 };

export function derive(s: GameState, domain: ObjectId[], onlyCda?: ObjectId, through?: LayerName): Table {
  layerStats.derives++;
  let table: Table = new Map();
  for (const id of domain) {
    const o = pmapGet(s.objects, id);
    if (o) table.set(id, printedChars(o));
  }
  const base = (id: ObjectId) => {
    const o = pmapGet(s.objects, id);
    return o ? printedChars(o) : undefined;
  };
  const sources = new Set(domain.filter((id) => ["battlefield", "command", "graveyard"].includes(pmapGet(s.objects, id)?.zone ?? "")));
  const started: Started = new Map();

  for (const layer of LAYERS) {
    if (layer === "6") table = mapAll(table, (c, o) => withKeywordCounters(c, o), s);
    if (layer === "7a") table = mapAll(table, (c) => (c.types.includes("Creature") && (c.power === null || c.toughness === null) ? { ...c, power: c.power ?? 0, toughness: c.toughness ?? 0 } : c), s);
    // 208.4b (engine 0.22.0): what layers 7a and 7b leave is the base power and toughness
    if (layer === "7c") table = mapAll(table, (c, o) => withPTCounters({ ...c, basePower: c.power, baseToughness: c.toughness }, o), s);

    let all = gather(s, table, onlyCda !== undefined ? [onlyCda] : domain).filter((p) => (onlyCda === undefined ? true : p.cda));
    const fresh = all.filter((p) => p.layer === layer && !started.has(p.effectKey));
    const locked = [...started.values()].flatMap((x) => x.parts.filter((p) => p.layer === layer));
    const parts = [...locked, ...fresh];
    if (!parts.length) {
      if (layer === through) break;
      continue;
    }

    const run = (p: Part) => {
      const pl = plan(s, table, started, sources, p);
      if (pl.exists && p.abilityKey !== undefined && !p.cda && !started.has(p.effectKey)) {
        // 613.6: from now on this effect applies in its later layers, to the same objects for the same `affects`.
        started.set(p.effectKey, { parts: all.filter((x) => x.effectKey === p.effectKey), sets: new Map() });
      }
      const st = started.get(p.effectKey);
      if (st && pl.exists) st.sets.set(JSON.stringify(p.affects ?? null), pl.ids);
      table = applyPart(s, table, p, pl, base);
    };

    // 613.3, 613.4a: characteristic-defining abilities first, in timestamp order.
    for (const p of parts.filter((x) => x.cda).sort(byTime)) run(p);
    // engine 0.18.0 (613.1f, 702.1): "can't have or gain [an ability]" wins over every grant in layer 6, whatever
    // its timestamp, so those parts run after all the others there
    const late = parts.filter((x) => !x.cda && x.op === "cantHave").sort(byTime);
    let rest = parts.filter((x) => !x.cda && x.op !== "cantHave").sort(byTime);
    // 7c only adds and subtracts, so order can't change the result; skip the dependency trials there.
    const checkDeps = layer !== "7c";
    while (rest.length) {
      let pick = rest[0];
      if (checkDeps && rest.length > 1 && rest.some(dynamic)) pick = nextByDependency(s, table, started, sources, rest, base) ?? rest[0];
      run(pick);
      rest = rest.filter((x) => x !== pick); // 613.8c: the rest are looked at again
    }
    for (const p of late) run(p);
    // engine 0.37.0 (613.8, 611.3a): a static ability gained in layer 6 whose own effect is a layer 6 effect
    // (Rune of Sustenance gives an Equipment "equipped creature has lifelink") applies too, after the grant
    if (layer === "6" && parts.some((p) => p.op === "gainAbility" || p.op === "gainActivatedOf")) {
      const seen = new Set(parts.map((p) => p.effectKey));
      for (let round = 0; round < 4; round++) {
        all = gather(s, table, onlyCda !== undefined ? [onlyCda] : domain).filter((p) => (onlyCda === undefined ? true : p.cda));
        const more = all.filter((p) => p.layer === "6" && !seen.has(p.effectKey) && !started.has(p.effectKey));
        if (!more.length) break;
        for (const p of more) seen.add(p.effectKey);
        for (const p of more.filter((x) => x.op !== "cantHave").sort(byTime)) run(p);
        for (const p of more.filter((x) => x.op === "cantHave").sort(byTime)) run(p);
        for (const p of late) run(p);
      }
    }
    if (layer === through) break;
  }
  return table;
}

/** 613.8b: the earliest part that depends on no other part still waiting; in a loop, plain timestamp order. */
function nextByDependency(s: GameState, table: Table, started: Started, sources: Set<ObjectId>, rest: Part[], base: (id: ObjectId) => Characteristics | undefined): Part | null {
  const now = new Map<Part, string>();
  const plans = new Map<Part, Plan>();
  for (const p of rest) {
    const pl = plan(s, table, started, sources, p);
    plans.set(p, pl);
    now.set(p, fingerprint(pl));
  }
  const after = new Map<Part, Table>();
  const tableAfter = (b: Part) => {
    let t = after.get(b);
    if (!t) {
      t = applyPart(s, table, b, plans.get(b)!, base);
      after.set(b, t);
    }
    return t;
  };
  for (const a of rest) {
    if (!dynamic(a)) return a; // a fixed effect with literal arguments depends on nothing
    const dependsOnAny = rest.some((b) => {
      if (b === a || b.effectKey === a.effectKey) return false;
      if (!plans.get(b)!.exists) return false;
      if (a.cda !== b.cda) return false; // 613.8a(c)
      return fingerprint(plan(s, tableAfter(b), started, sources, a)) !== now.get(a);
    });
    if (!dependsOnAny) return a;
  }
  return null;
}

function mapAll(table: Table, f: (c: Characteristics, o: GameObject) => Characteristics, s: GameState): Table {
  let next: Table | null = null;
  for (const [id, c] of table) {
    const o = pmapGet(s.objects, id);
    if (!o) continue;
    const n = f(c, o);
    if (n !== c) {
      next ??= new Map(table);
      next.set(id, n);
    }
  }
  return next ?? table;
}

// ---------------------------------------------------------------- players and rules (613.10, 613.11)

/** 613.10: keyword abilities players have (hexproof, protection, shroud), from static abilities and resolved effects. */
export function playerKeywords(s: GameState, seat: Seat, readChars: (id: ObjectId) => Characteristics): KeywordAbility[] {
  type P = { timestamp: number; op: string; arg: Json };
  const parts: P[] = [];
  for (const id of s.zones.battlefield) {
    const o = pmapGet(s.objects, id);
    if (!o || o.status.phasedOut) continue;
    const c = readChars(id);
    for (const inst of c.abilities) {
      if (inst.ability.kind !== "static" || !Array.isArray(inst.ability.effects)) continue;
      for (const e of inst.ability.effects as JsonObject[]) {
        const cont = e?.continuous as JsonObject | undefined;
        if (!cont || cont.player === undefined) continue;
        const ctx: EvalCtx = { controller: c.controller, self: id, vars: {}, x: 0, castWith: [] };
        if (!seatsFor(s, ctx, cont.player).includes(seat)) continue;
        if (inst.ability.if !== undefined && !test(s, ctx, inst.ability.if)) continue; // 611.3a
        for (const [op, arg] of Object.entries((cont.do ?? {}) as JsonObject)) parts.push({ timestamp: o.timestamp, op, arg });
      }
    }
  }
  for (const e of s.effects) {
    if (!e.players?.includes(seat)) continue;
    for (const p of e.parts) parts.push({ timestamp: e.timestamp, op: p.op, arg: p.arg });
  }
  let out: KeywordAbility[] = [];
  for (const p of parts.sort((a, b) => a.timestamp - b.timestamp)) {
    if (p.op === "gainAbility") out = [...out, ...abilityList(p.arg).filter((a) => a.kind === "keyword").map((a) => a as unknown as KeywordAbility)];
    if (p.op === "removeAbility") out = out.filter((k) => !keywordNames(p.arg).includes(k.keyword));
  }
  return out;
}

function seatsFor(s: GameState, ctx: EvalCtx, who: Json): Seat[] {
  const live = s.seatOrder.filter((x) => !s.seats[x].lost);
  if (who === "each" || who === "any") return live;
  if (who === "opponent" || who === "opponents") return live.filter((x) => x !== ctx.controller);
  const one = seatOf(s, ctx, who);
  return one === null ? [] : [one];
}

/** 613.11: rule changes in force (skip a step, maximum hand size, can't be countered), with who they're for. */
export type RuleChange = { rule: JsonObject; controller: Seat; source: ObjectId; effect?: ContinuousEffect };

export function ruleChanges(s: GameState, readChars: (id: ObjectId) => Characteristics): RuleChange[] {
  const out: RuleChange[] = [];
  for (const id of [...s.zones.battlefield, ...s.zones.command]) {
    const o = pmapGet(s.objects, id);
    if (!o || o.status.phasedOut || (o.zone === "command" && o.def.layout !== "emblem")) continue;
    const c = readChars(id);
    for (const inst of c.abilities) {
      if (inst.ability.kind !== "static" || !Array.isArray(inst.ability.effects)) continue;
      if (inst.ability.if !== undefined && !test(s, { controller: c.controller, self: id, vars: {}, x: 0, castWith: [] }, inst.ability.if)) continue; // 611.3a
      for (const e of inst.ability.effects as JsonObject[]) if (e && typeof e === "object" && e.ruleEffect) out.push({ rule: e.ruleEffect as JsonObject, controller: c.controller, source: id });
    }
  }
  for (const e of s.effects) {
    if (e.whileExists !== undefined && !pmapGet(s.objects, e.whileExists)) continue; // 611.2b (engine 0.34.0): rule effects end with their source too
    for (const p of e.parts) if (p.layer === "rule") out.push({ rule: p.arg as JsonObject, controller: e.controller, source: e.source, effect: e });
  }
  return out;
}
