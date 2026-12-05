// Working out a script's references, selectors, numbers and conditions against a game state
// (docs/card-language.md, "Building blocks"). Everything reads derived characteristics through `chars`,
// and falls back to last known information (LKI) for an object that has already changed zones.
/* eslint-disable @typescript-eslint/no-explicit-any -- scripts are checked by validate.ts before they get here */

import { chars, rulesInForce } from "../chars";
import { printedFace } from "../cards";
import { isCreatureType } from "../layers";
import { manaAbilitiesOf } from "./abilities";
import { pmapGet, pmapValues } from "../pmap";
import { living, maybeObj, pairedOf } from "../state";
import { monarchOf } from "../monarch";
import { initiativeOf } from "../dungeons";
import { attackedThisTurn, attackersThisTurn, timesAttacked } from "../turn-memory";
import type { CardDef, Characteristics, ChosenValues, Color, GameState, ManaType, ObjectId, Seat } from "../types";
import type { Json, JsonObject, Ref, Val } from "./script-types";

export type EvalCtx = {
  controller: Seat;
  self: ObjectId;
  vars: Record<string, Val>;
  x: number;
  castWith: string[];
  moved?: Record<number, number>;
};

/** engine 0.36.0: the object itself was cast (its cast record, not a copy) — for conditions read with no castWith words. */
function wasCastSelf(s: GameState, id: ObjectId): boolean {
  const o = maybeObj(s, id);
  return !!o?.castInfo && !o.isCopy && !o.isToken;
}

export const refKey = (r: Ref) => ("o" in r ? `o${r.o}` : `p${r.p}`);
export const isObjRef = (r: Ref): r is { o: number } => "o" in r;
export const objIds = (refs: Ref[]) => refs.filter(isObjRef).map((r) => r.o);
export const seatRefs = (refs: Ref[]) => refs.filter((r): r is { p: number } => "p" in r).map((r) => r.p);

/**
 * 607.2d: what was chosen for an object ("the chosen creature type"). While it is entering, the choice rides
 * on the move being replaced (614.12) until the new object exists; after it leaves, its last known state has it.
 */
export function chosenOf(s: GameState, id: ObjectId): ChosenValues | undefined {
  const o = maybeObj(s, id) ?? pmapGet(s.lastKnown, id);
  if (o?.chosen) return o.chosen;
  const e = s.resolving?.replacing?.event;
  return e && e.kind === "move" && e.object === id ? e.opts.chosen : undefined;
}

const WUBRG: Color[] = ["W", "U", "B", "R", "G"];

/**
 * 903.4: a card's color identity: the colors of the mana symbols in its mana costs and rules text (hybrid and
 * Phyrexian symbols count every color in them), plus its color indicator and colors, on every face (903.4d).
 * Reminder text, in parentheses, is ignored (903.4a). Returned in WUBRG order.
 */
export function colorIdentity(def: CardDef): Color[] {
  const found = new Set<string>();
  for (const f of def.faces) {
    for (const c of f.colors) found.add(c);
    const text = `${f.manaCost ?? ""} ${f.oracleText.replace(/\([^)]*\)/g, "")}`;
    for (const m of text.matchAll(/\{([^}]+)\}/g)) for (const part of m[1].split("/")) found.add(part);
  }
  return WUBRG.filter((c) => found.has(c));
}

/** The commanders a player owns (903.3), wherever they are; empty in a game without commanders (903.4f). */
export function commandersOf(s: GameState, seat: Seat): ObjectId[] {
  return pmapValues(s.objects).filter((o) => o.isCommander && o.owner === seat).map((o) => o.id);
}

/** 903.4: the player's commander's color identity (the union for partners); empty with no commander (903.4f). */
export function commanderColors(s: GameState, seat: Seat): Color[] {
  const found = new Set<Color>();
  for (const id of commandersOf(s, seat)) for (const c of colorIdentity(maybeObj(s, id)!.def)) found.add(c);
  return WUBRG.filter((c) => found.has(c));
}

/** What a mana ability's `add` reads from the game: its amounts, the chosen color, the commander's colors. */
export type ManaReader = { test: (c: Json) => boolean; num: (e: Json) => number; chosenColor?: ManaType; commanderColors: () => ManaType[]; landsCouldMake: (who: "you" | "opponents") => ManaType[]; colorsAmong: (sel: Json) => ManaType[] };

export function manaReader(s: GameState, id: ObjectId, seen: ReadonlySet<ObjectId> = new Set([id])): ManaReader {
  const o = maybeObj(s, id);
  const controller = o ? chars(s, id).controller : 0;
  const ctx: EvalCtx = { controller, self: id, vars: {}, x: 0, castWith: [] };
  const chosen = chosenOf(s, id)?.color;
  return {
    num: (e) => numberOf(s, ctx, e),
    test: (c) => test(s, ctx, c),
    ...(chosen ? { chosenColor: chosen } : {}),
    commanderColors: () => commanderColors(s, controller),
    landsCouldMake: (who) => landsCouldMake(s, controller, who, seen),
    colorsAmong: (sel) => colorsAmong(s, ctx, sel),
  };
}

/**
 * 106.7 (engine 0.16.0): the types of mana the lands a player (or their opponents) control could produce: what
 * their mana abilities would add if they resolved now, costs ignored. A land whose ability asks the same question
 * is read once at most (`seen`), so two Reflecting Pools don't feed each other.
 */
export function landsCouldMake(s: GameState, controller: Seat, who: "you" | "opponents", seen: ReadonlySet<ObjectId>): ManaType[] {
  const found = new Set<ManaType>();
  for (const id of s.zones.battlefield) {
    if (seen.has(id)) continue;
    const c = chars(s, id);
    if (!c.types.includes("Land")) continue;
    if (who === "you" ? c.controller !== controller : c.controller === controller || s.seats[c.controller]?.lost) continue;
    for (const m of manaAbilitiesOf(c.abilities, c.subtypes, manaReader(s, id, new Set([...seen, id])))) for (const b of m.options) for (const t of b) found.add(t);
  }
  return (["W", "U", "B", "R", "G", "C"] as ManaType[]).filter((t) => found.has(t));
}

/** 205.3m: does an object with these characteristics have this creature type (changeling counts as every one)? */
export function hasCreatureType(c: Characteristics, type: string): boolean {
  return c.subtypes.some((x) => x.toLowerCase() === type.toLowerCase()) || (!!c.allCreatureTypes && isCreatureType(type));
}

/**
 * engine 0.17.0: "target creatures that share a creature type": which of these objects could be in a group of at
 * least `min` that all have one creature type (205.3m: an object with every creature type has each one).
 */
export function inSharedTypeGroup(cs: Characteristics[], min: number): boolean[] {
  const types = [...new Set(cs.flatMap((c) => c.subtypes.filter((x) => isCreatureType(x))))];
  const all = cs.map((c) => !!c.allCreatureTypes);
  const ok = cs.map(() => false);
  if (all.filter(Boolean).length >= min) all.forEach((a, i) => (ok[i] = ok[i] || a));
  for (const ty of types) {
    const members = cs.map((c) => hasCreatureType(c, ty));
    if (members.filter(Boolean).length >= min) members.forEach((m, i) => (ok[i] = ok[i] || m));
  }
  return ok;
}

/** Characteristics now, or the last known ones if the object left its zone (608.2h, 113.7a). */
/** Do these two share a creature type? An object with every creature type (205.3m) shares with any that has one. */
export function sharesCreatureType(a: Characteristics, b: Characteristics): boolean {
  const ta = a.subtypes.filter((t) => isCreatureType(t));
  const tb = b.subtypes.filter((t) => isCreatureType(t));
  if (a.allCreatureTypes) return !!b.allCreatureTypes || tb.length > 0;
  if (b.allCreatureTypes) return ta.length > 0;
  return ta.some((t) => tb.includes(t));
}

export function charsOf(s: GameState, id: ObjectId): Characteristics | null {
  if (maybeObj(s, id)) return chars(s, id);
  return pmapGet(s.lki, id) ?? null;
}

/** engine 0.34.0: names held by a variable: strings as they are, objects by their current or last known name. */
function namesIn(s: GameState, v: unknown): string[] {
  return (Array.isArray(v) ? v : [v]).flatMap((x) => (typeof x === "string" ? [x] : x && typeof x === "object" && "o" in x ? [nameOfRef(s, (x as { o: ObjectId }).o)] : [])).filter((n): n is string => !!n);
}
const nameOfRef = (s: GameState, id: ObjectId): string | undefined => (maybeObj(s, id) ? chars(s, id).name : pmapGet(s.lastKnown, id) ? printedFace(pmapGet(s.lastKnown, id)!).name : undefined);

const lower = (x: unknown): string[] => (Array.isArray(x) ? x : [x]).map((w) => String(w).toLowerCase());
const COLOR_CODE: Record<string, string> = { white: "W", blue: "U", black: "B", red: "R", green: "G", W: "W", U: "U", B: "B", R: "R", G: "G" };

function relation(s: GameState, ctx: EvalCtx, seat: Seat, rel: string): boolean {
  switch (rel) {
    case "you":
      return seat === ctx.controller;
    case "opponent":
    case "notYou":
      return seat !== ctx.controller;
    case "any":
    case "each":
      return true;
    case "defending":
    case "active":
    case "enchanted":
      // engine 0.35.0: "creatures defending player controls" (the selector check accepted it, nothing matched)
      return seatOf(s, ctx, rel) === seat;
    default:
      // engine 0.21.0: a variable holding several players ("those opponents") matches any of them
      if (rel.startsWith("$")) return seatOf(s, ctx, rel) === seat || seatsOf(s, ctx, rel).includes(seat);
      return false;
  }
}

/** engine 0.25.0: a selector's number comparisons can name the object being looked at as `$it` (Drown in the Loch). */
const itCtx = (ctx: EvalCtx, ref: Ref): EvalCtx => ({ ...ctx, vars: { ...ctx.vars, it: [ref] } });

function compareNum(s: GameState, ctx: EvalCtx, value: number | null, spec: any): boolean {
  if (value === null) return false;
  // engine 0.15.0: { even: true } / { odd: true } ("even mana values", 0 is even)
  if (typeof spec === "object" && spec !== null && !Array.isArray(spec) && ("even" in spec || "odd" in spec)) return (value % 2 === 0) === (spec.even === true || spec.odd === false);
  if (typeof spec === "object" && spec !== null && !Array.isArray(spec) && Object.keys(spec).some((k) => /[<>=!]/.test(k))) {
    return Object.entries(spec).every(([op, n]) => cmp(value, op, numberOf(s, ctx, n as Json)));
  }
  return value === numberOf(s, ctx, spec);
}

export function cmp(a: number, op: string, b: number): boolean {
  switch (op) {
    case "<":
      return a < b;
    case "<=":
      return a <= b;
    case ">":
      return a > b;
    case ">=":
      return a >= b;
    case "==":
      return a === b;
    case "!=":
      return a !== b;
  }
  return false;
}

// ---------------------------------------------------------------- selectors

/** Does `ref` match the selector, from the point of view of `ctx.controller`? */
export function matches(s: GameState, ctx: EvalCtx, ref: Ref, sel: any): boolean {
  if (!sel || typeof sel !== "object") return false;
  if ("p" in ref) return matchesPlayer(s, ctx, ref.p, sel);
  const o = maybeObj(s, ref.o);
  if (!o) return sel.lki === true && matchesLki(s, ctx, ref.o, sel);
  // 702.26b: a phased-out permanent is treated as though it doesn't exist.
  if (o.status.phasedOut) return false;
  const c = chars(s, ref.o);
  for (const [k, v] of Object.entries(sel)) {
    switch (k) {
      case "type":
        if (!lower(v).some((t) => c.types.some((x) => x.toLowerCase() === t))) return false;
        break;
      case "subtype":
        // 205.3m: "every creature type" (changeling, Omo's everything counter) counts as each one.
        // engine 0.27.0: a $variable holding chosen types ("a type chosen this way", Patriarch's Bidding)
        if (!lower(typeof v === "string" && v.startsWith("$") ? ctx.vars[v.slice(1)] : v).some((t) => c.subtypes.some((x) => x.toLowerCase() === t) || (!!c.allCreatureTypes && isCreatureType(t.charAt(0).toUpperCase() + t.slice(1))))) return false;
        break;
      case "supertype":
        if (!lower(v).some((t) => c.supertypes.some((x) => x.toLowerCase() === t))) return false;
        break;
      case "color": {
        const ok = (Array.isArray(v) ? v : [v]).some((col: string) => {
          if (col === "colorless") return c.colors.length === 0;
          if (col === "multicolored") return c.colors.length > 1;
          if (col === "monocolored") return c.colors.length === 1;
          return c.colors.includes(COLOR_CODE[col] as never);
        });
        if (!ok) return false;
        break;
      }
      case "controller": {
        const ctrl = o.zone === "battlefield" || o.zone === "stack" ? c.controller : o.owner;
        // engine 0.36.0: a player expression too ({ controllerOf: "$t" }, Observed Stasis)
        if (v !== null && typeof v === "object" ? seatOf(s, ctx, v as Json) !== ctrl : !relation(s, ctx, ctrl, v as string)) return false;
        break;
      }
      case "owner":
        // engine 0.28.0: a player expression ("artifact card in that player's graveyard", { controllerOf: "$a" }, Goblin Welder)
        if (v !== null && typeof v === "object" ? seatOf(s, ctx, v as Json) !== o.owner : !relation(s, ctx, o.owner, v as string)) return false;
        break;
      case "player":
        return false;
      case "zone":
        if (o.zone !== v && v !== "anywhere") return false;
        break;
      case "kind":
        if (!kindMatches(o, v as string)) return false;
        break;
      case "name": // the whole name, never part of it; engine 0.34.0: a $variable holding names (or a chosen card name)
        if (!lower(typeof v === "string" && v.startsWith("$") ? namesIn(s, ctx.vars[v.slice(1)]) : v).includes(c.name.toLowerCase())) return false;
        break;
      case "manaValue":
        if (!compareNum(s, itCtx(ctx, ref), c.manaValue, v)) return false;
        break;
      case "power":
        if (!compareNum(s, itCtx(ctx, ref), c.power, v)) return false;
        break;
      case "toughness":
        if (!compareNum(s, itCtx(ctx, ref), c.toughness, v)) return false;
        break;
      case "targetCount":
        // 115.9a: "a spell with a single target": how many times a target was chosen for it (a spell or ability on the stack)
        if (o.zone !== "stack" || !compareNum(s, ctx, Object.values(o.targets ?? {}).reduce((n, r) => n + r.length, 0), v)) return false;
        break;
      case "source": {
        // engine 0.37.0 (113.7): an ability on the stack whose source matches (as it last existed, if it has left)
        if (o.zone !== "stack" || !o.ability) return false;
        const sid = o.ability.source;
        if (!(maybeObj(s, sid) ? matches(s, ctx, { o: sid }, v) : matchesLki(s, ctx, sid, { ...(v as object), lki: true }))) return false;
        break;
      }
      case "abilityKind":
        // engine 0.19.0 (113.3b-c): a triggered or an activated ability on the stack
        if (o.zone !== "stack" || !o.ability || (v === "triggered") !== !!o.ability.trigger) return false;
        break;
      case "targets":
        // engine 0.19.0 (115.1): "a spell that targets a permanent you control": one of its chosen targets matches
        if (o.zone !== "stack" || !Object.values(o.targets ?? {}).some((refs) => refs.some((r) => matches(s, ctx, r, v)))) return false;
        break;
      case "tapped":
        if (o.status.tapped !== v) return false;
        break;
      case "faceDown":
        // 708.2 (engine 0.37.0): a face-down permanent or spell
        if (!!o.status.faceDown !== v) return false;
        break;
      case "other":
        if ((ref.o !== ctx.self) !== v) return false;
        break;
      case "self":
        if ((ref.o === ctx.self) !== v) return false;
        break;
      case "not":
        if (matches(s, ctx, ref, v)) return false;
        break;
      case "anyOf":
        if (!(v as any[]).some((x) => matches(s, ctx, ref, x))) return false;
        break;
      case "allOf":
        if (!(v as any[]).every((x) => matches(s, ctx, ref, x))) return false;
        break;
      case "with": {
        const w = v as { keyword?: string; counter?: string };
        // engine 0.30.0: "as though it had flash" isn't having flash
        // engine 0.33.0: other fields name the keyword's parameters ({ keyword: "landwalk", of: { subtype: "Island" } } is islandwalk)
        const params = Object.entries(w).filter(([k]) => k !== "keyword" && k !== "counter");
        if (w.keyword && !c.keywords.some((x) => x.keyword === w.keyword && !(x as { asThough?: boolean }).asThough && params.every(([k, pv]) => JSON.stringify((x as Record<string, unknown>)[k]) === JSON.stringify(pv)))) return false;
        if (w.counter === "any" ? !Object.values(o.counters).some((n) => n > 0) : w.counter && !((o.counters[w.counter] ?? 0) > 0)) return false; // "any": with counters on it
        break;
      }
      case "attachedTo": {
        const to = objIds(refsOf(s, ctx, v as Json));
        if (typeof o.attachedTo !== "number" || !to.includes(o.attachedTo)) return false;
        break;
      }
      case "is":
        if (!objIds(refsOf(s, ctx, v as Json)).includes(ref.o)) return false;
        break;
      case "linked":
        if (!linkedIds(s, ctx, v as string).includes(ref.o)) return false;
        break;
      case "commander":
        // 903.3: one of the cards designated as a commander (it stays one in every zone)
        if (!!o.isCommander !== v) return false;
        break;
      case "castFrom":
        // engine 0.27.0 (601.2a): a spell on the stack that was cast from that zone (a copy was never cast, 707.10)
        if (o.zone !== "stack" || o.ability || o.castInfo?.fromZone === undefined || !zoneIn(o.castInfo.fromZone, v)) return false;
        break;
      case "wasCastFrom":
        // engine 0.28.0 (601.2a, 608.3): a permanent whose spell was cast from that zone ("if you didn't cast it from your hand", Chainer)
        if (o.zone !== "battlefield" || o.castInfo?.fromZone === undefined || !zoneIn(o.castInfo.fromZone, v)) return false;
        break;
      case "firstCastFrom": {
        // engine 0.27.0: "the first spell you cast from exile each turn": cast from that zone, and its controller cast
        // no other spell from there earlier this turn (records after its own don't count)
        if (o.zone !== "stack" || o.ability || o.castInfo?.fromZone === undefined || !zoneIn(o.castInfo.fromZone, v)) return false;
        const casts = s.turnMemory.casts ?? [];
        const at = casts.findIndex((r) => r.object === o.id);
        const seat = o.controller;
        if ((at < 0 ? casts : casts.slice(0, at)).some((r) => r.seat === seat && r.from !== undefined && zoneIn(r.from, v))) return false;
        break;
      }
      case "goaded": {
        // 701.15 (engine 0.35.0): goaded by any player
        const g = rulesInForce(s).some((r) => {
          const arg = r.rule.goaded as any;
          if (arg === undefined) return false;
          const ids = arg && typeof arg === "object" && Array.isArray(arg.ids) ? (arg.ids as number[]) : objIds(refsOf(s, { controller: r.controller, self: r.source, vars: r.effect?.vars ?? {}, x: 0, castWith: [] }, arg));
          return ids.includes(ref.o);
        });
        if (g !== v) return false;
        break;
      }
      case "marked": {
        // engine 0.35.0: a designation (monstrous, suspected, saddled)
        const marks = maybeObj(s, ref.o)?.marks ?? [];
        if (typeof v === "string" ? !marks.includes(v) : marks.includes((v as any).not)) return false;
        break;
      }
      case "paired":
        // 702.95 (engine 0.30.0): paired with another creature by soulbond
        if ((pairedOf(s, ref.o) !== null) !== v) return false;
        break;
      case "pairedWith": {
        // 702.95 (engine 0.30.0): "the creature paired with this one"
        const mate = pairedOf(s, ref.o);
        if (mate === null || !objIds(refsOf(s, ctx, v as Json)).includes(mate)) return false;
        break;
      }
      case "manaFrom":
      case "firstManaFrom": {
        // engine 0.30.0 (106.3, 601.2h): a spell whose cost was paid with mana from such a source (Rain of Riches,
        // Tecutlan); firstManaFrom also needs it to be the first such spell its controller cast this turn
        const m = v as { subtype?: string; source?: "self" };
        const fits = (list: { source: ObjectId; subtypes: string[] }[] | undefined) =>
          !!list?.some((x) => (m.subtype === undefined || x.subtypes.includes(m.subtype)) && (m.source === undefined || x.source === ctx.self));
        if (o.zone !== "stack" || o.ability || !fits(o.castInfo?.manaFrom)) return false;
        if (k === "firstManaFrom") {
          const casts = s.turnMemory.casts ?? [];
          const at = casts.findIndex((r) => r.object === o.id);
          if ((at < 0 ? casts : casts.slice(0, at)).some((r) => r.seat === o.controller && fits(r.manaFrom))) return false;
        }
        break;
      }
      case "attacking": {
        // 506.4, 508.1k: an attacking creature, or (with a player relation) one attacking that player or their planeswalker
        const a = s.combat?.attackers.find((x) => x.id === ref.o);
        if (typeof v === "boolean") {
          if (!!a !== v) return false;
        } else {
          if (!a) return false;
          // engine 0.34.0 (506.3, 508.1b): "attacking you" means attacking that player directly; { player, orPermanents: true }
          // also counts that player's planeswalkers and the battles they protect ("you or a planeswalker you control")
          const spec = typeof v === "string" ? { player: v, orPermanents: false } : (v as { player: string; orPermanents?: boolean });
          if (!("p" in a.target) && !spec.orPermanents) return false;
          // engine 0.32.0 (310.9d): a creature attacking a battle attacks its protector
          const target = "p" in a.target ? a.target.p : maybeObj(s, a.target.o) ? battleProtector(s, a.target.o) ?? chars(s, a.target.o).controller : -1;
          if (!relation(s, ctx, target, spec.player)) return false;
        }
        break;
      }
      case "inCombatWith": {
        // 509.1g-h (engine 0.24.0): "blocking or blocked by a Goblin or Orc": a creature it blocks or that blocks it fits
        const pairs = s.combat?.blockers ?? [];
        const partners = [...pairs.filter((b) => b.id === ref.o).map((b) => b.attacker), ...pairs.filter((b) => b.attacker === ref.o).map((b) => b.id)];
        if (!partners.some((x) => maybeObj(s, x) && matches(s, ctx, { o: x }, v))) return false;
        break;
      }
      case "blocking":
        // 509.1g: a creature declared as a blocker that is still on the battlefield
        if (!!s.combat?.blockers.some((x) => x.id === ref.o) !== v) return false;
        break;
      case "blocked":
        // 509.1h: an attacking creature that became blocked (it stays blocked)
        if (!(s.combat?.attackers.some((x) => x.id === ref.o) && s.combat.blocked.includes(ref.o) === v)) return false;
        break;
      case "unblocked":
        // 509.1h: an attacking creature no creature blocked, once blockers have been declared
        if (!(s.combat?.attackers.some((x) => x.id === ref.o) && (s.combat.toBlock !== null && !s.combat.blocked.includes(ref.o)) === v)) return false;
        break;
      case "attackedThisTurn":
        // 508.1: a creature declared as an attacker this turn (it is still the same object)
        if (attackedThisTurn(s, ref.o) !== v) return false;
        break;
      case "ringBearer": {
        // 701.54a (engine 0.23.0): its controller's Ring-bearer
        const bearer = o.zone === "battlefield" && s.seats[c.controller]?.ring?.bearer === ref.o;
        if (bearer !== v) return false;
        break;
      }
      case "named": {
        // engine 0.26.0 (201.3): has the chosen name ("a card with the chosen name"); a two-faced card has either face's
        // name or its full name
        // engine 0.37.0: { chosen: true }: the name chosen for this ability's source (607.2d)
        const want = String(v && typeof v === "object" && (v as { chosen?: boolean }).chosen === true ? chosenOf(s, ctx.self)?.cardName ?? "\u0000" : typeof v === "string" && v.startsWith("$") ? ctx.vars[v.slice(1)] : v).toLowerCase();
        const names = [c.name, ...o.def.faces.map((f) => f.name), o.def.faces.map((f) => f.name).join(" // ")].map((n) => n.toLowerCase());
        if (!names.includes(want)) return false;
        break;
      }
      case "drawnThisTurn":
        // engine 0.26.0 (121.1): a card in a hand that was drawn this turn (Sylvan Library); it keeps its id while it stays there
        if ((o.zone === "hand" && !!s.turnMemory.drawn?.includes(ref.o)) !== v) return false;
        break;
      case "movedThisTurn": {
        // engine 0.36.0: it got where it is by a move this turn ({ from, to } narrow it; true: any move), so "a card put
        // into a graveyard from the battlefield this turn" (Continue?, Samwise, Brought Back)
        const spec = (v && typeof v === "object" ? v : {}) as JsonObject;
        const hit = (s.turnMemory.moves ?? []).some((m) => m.o === ref.o && m.to === o.zone && (spec.from === undefined || zoneIn(m.from, spec.from)) && (spec.to === undefined || zoneIn(m.to, spec.to)));
        if (hit !== (v !== false)) return false;
        break;
      }
      case "milledThisTurn":
        // engine 0.36.0 (701.17): a card milled this turn, still where it was milled to
        if (!!s.turnMemory.milled?.includes(ref.o) !== v) return false;
        break;
      case "dealtDamageThisTurn": {
        // engine 0.36.0: this object dealt damage this turn ({ to: you / opponent / $p, combat }; true: to anything)
        const spec = (v && typeof v === "object" ? v : {}) as JsonObject;
        const hit = (s.turnMemory.damageLog ?? []).some((d) => d.source === ref.o && (spec.combat === undefined || d.combat === spec.combat) && (spec.to === undefined || ("p" in d.to && relation(s, ctx, d.to.p, spec.to as string))));
        if (hit !== (v !== false)) return false;
        break;
      }
      case "countersPutThisTurn": {
        // engine 0.36.0: a counter (of that kind, with a string) was put on it this turn (Wakka)
        const hit = (s.turnMemory.countersPut ?? []).some((c) => c.o === ref.o && (typeof v !== "string" || c.kind === v));
        if (hit !== (v !== false)) return false;
        break;
      }
      case "enteredThisTurn":
        // a permanent that entered the battlefield this turn
        if ((o.zone === "battlefield" && !!s.turnMemory.entered?.includes(ref.o)) !== v) return false;
        break;
      case "sameName": {
        // engine 0.15.0: has the same name as one of those objects (another one: never itself; 201.2)
        const names = objIds(refsOf(s, ctx, v as Json)).filter((x) => x !== ref.o).map((x) => charsOf(s, x)?.name);
        if (!names.includes(c.name)) return false;
        break;
      }
      case "sharesCreatureType": {
        // engine 0.15.0: shares at least one creature type with one of those objects (changeling counts as all)
        const others = objIds(refsOf(s, ctx, v as Json)).filter((x) => x !== ref.o);
        if (!others.some((x) => { const oc = charsOf(s, x); return !!oc && sharesCreatureType(c, oc); })) return false;
        break;
      }
      case "chosenColor": {
        // 607.2d: "of the chosen color": the color chosen for this ability's source
        const col = chosenOf(s, ctx.self)?.color;
        if ((col !== undefined && c.colors.includes(col)) !== v) return false;
        break;
      }
      case "lki":
        break;
      case "hasManaAbility": {
        // 605.1a (engine 0.22.0): "a card with a mana ability": a scripted mana ability, or a basic land type's (305.6)
        const has = c.abilities.some((a) => a.ability.kind === "mana") || ["Plains", "Island", "Swamp", "Mountain", "Forest"].some((t) => c.subtypes.includes(t));
        if (has !== v) return false;
        break;
      }
      case "powerAboveBase": {
        // 208.4b (engine 0.22.0): "with power greater than its base power" (Kutzil)
        const above = c.power !== null && c.power > (c.basePower ?? c.power);
        if (above !== v) return false;
        break;
      }
      case "controllerCombatDamagedBy": {
        // 510.2 (engine 0.24.0): "whose controller was dealt combat damage by this creature this turn" (turn-memory.ts)
        const by = objIds(refsOf(s, ctx, v as Json));
        if (!by.some((x) => (s.turnMemory.combatDamaged?.[x] ?? []).includes(c.controller))) return false;
        break;
      }
      case "withCounter":
        // 122.1 (engine 0.24.0): has at least one counter of that kind on it
        if (!((o.counters[v as string] ?? 0) > 0)) return false;
        break;
      case "modified": {
        // 700.9 (engine 0.17.0): it has a counter, is equipped, or is enchanted by an Aura its controller controls
        const has = Object.values(o.counters).some((n) => n > 0) || s.zones.battlefield.some((b) => {
          const att = maybeObj(s, b);
          if (att?.attachedTo !== ref.o) return false;
          const ac = chars(s, b);
          return ac.subtypes.includes("Equipment") || (ac.subtypes.includes("Aura") && ac.controller === c.controller);
        });
        if (has !== v) return false;
        break;
      }
      case "sharesCardType": {
        // engine 0.17.0: shares at least one card type with one of those objects (205.2a)
        const others = objIds(refsOf(s, ctx, v as Json)).filter((x) => x !== ref.o);
        if (!others.some((x) => { const oc = charsOf(s, x); return !!oc && oc.types.some((t) => c.types.includes(t)); })) return false;
        break;
      }
      case "chosenCardType": {
        // engine 0.17.0, 607.2d: "of the chosen type" when the source chose a card type with `choose: { option }`
        const t = chosenOf(s, ctx.self)?.option;
        if ((t !== undefined && c.types.some((x) => x.toLowerCase() === t.toLowerCase())) !== v) return false;
        break;
      }
      case "chosenType": {
        // 607.2d: "of the chosen type": the creature type chosen for this ability's source
        const t = chosenOf(s, ctx.self)?.creatureType;
        if ((t !== undefined && hasCreatureType(c, t)) !== v) return false;
        break;
      }
    }
  }
  return true;
}

/**
 * engine 0.17.0: `lki: true` lets a selector read an object that already left its zone (a sacrificed or
 * discarded cost, 608.2h) by its last known characteristics. Only characteristic fields are read.
 */
function matchesLki(s: GameState, ctx: EvalCtx, id: ObjectId, sel: any): boolean {
  const c = pmapGet(s.lki, id);
  if (!c) return false;
  for (const [k, v] of Object.entries(sel)) {
    switch (k) {
      case "lki":
        break;
      case "type":
        if (!lower(v).some((t) => c.types.some((x) => x.toLowerCase() === t))) return false;
        break;
      case "subtype":
        if (!lower(v).some((t) => c.subtypes.some((x) => x.toLowerCase() === t) || (!!c.allCreatureTypes && isCreatureType(t.charAt(0).toUpperCase() + t.slice(1))))) return false;
        break;
      case "supertype":
        if (!lower(v).some((t) => c.supertypes.some((x) => x.toLowerCase() === t))) return false;
        break;
      case "color": {
        const ok = (Array.isArray(v) ? v : [v]).some((col: string) => {
          if (col === "colorless") return c.colors.length === 0;
          if (col === "multicolored") return c.colors.length > 1;
          if (col === "monocolored") return c.colors.length === 1;
          return c.colors.includes(COLOR_CODE[col] as never);
        });
        if (!ok) return false;
        break;
      }
      case "name": // the whole name, never part of it; engine 0.34.0: a $variable holding names (or a chosen card name)
        if (!lower(typeof v === "string" && v.startsWith("$") ? namesIn(s, ctx.vars[v.slice(1)]) : v).includes(c.name.toLowerCase())) return false;
        break;
      case "manaValue":
        if (!compareNum(s, itCtx(ctx, { o: id }), c.manaValue, v)) return false;
        break;
      case "power":
        if (!compareNum(s, itCtx(ctx, { o: id }), c.power, v)) return false;
        break;
      case "toughness":
        if (!compareNum(s, itCtx(ctx, { o: id }), c.toughness, v)) return false;
        break;
      case "is":
        if (!objIds(refsOf(s, ctx, v as Json)).includes(id)) return false;
        break;
      case "controller":
        // engine 0.27.0 (608.2h): who controlled it as it last existed ("for each creature exiled this way, its controller")
        if (!relation(s, ctx, c.controller, v as string)) return false;
        break;
      case "not":
        if (matchesLki(s, ctx, id, { ...(v as object), lki: true })) return false;
        break;
      case "anyOf":
        if (!(v as any[]).some((x) => matchesLki(s, ctx, id, x))) return false;
        break;
      case "allOf":
        if (!(v as any[]).every((x) => matchesLki(s, ctx, id, x))) return false;
        break;
      case "withCounter":
      case "with": {
        // engine 0.34.0 (608.2h): counters a permanent had as it last existed on the battlefield
        const kind = k === "withCounter" ? (v as string) : (v as { counter?: string; keyword?: string }).counter;
        const kw = k === "with" ? (v as { keyword?: string }).keyword : undefined;
        if (kw && !c.keywords.some((x) => x.keyword === kw)) return false;
        if (kind) {
          const counters = pmapGet(s.lastKnown, id)?.counters ?? {};
          if (kind === "any" ? !Object.values(counters).some((n) => n > 0) : !((counters[kind] ?? 0) > 0)) return false;
        }
        break;
      }
      default:
        return false;
    }
  }
  return true;
}

function kindMatches(o: NonNullable<ReturnType<typeof maybeObj>>, kind: string): boolean {
  switch (kind) {
    case "permanent":
      return o.zone === "battlefield";
    case "card":
      return !o.isToken && !o.ability && o.zone !== "stack" && o.zone !== "battlefield";
    case "spell":
      return o.zone === "stack" && !o.ability;
    case "ability":
      return o.zone === "stack" && !!o.ability;
    case "token":
      return !!o.isToken;
    case "nontoken":
      return !o.isToken;
    default:
      return false;
  }
}

function matchesPlayer(s: GameState, ctx: EvalCtx, seat: Seat, sel: any): boolean {
  if (s.seats[seat]?.lost) return false;
  for (const [k, v] of Object.entries(sel)) {
    switch (k) {
      case "kind":
        if (v !== "player") return false;
        break;
      case "player":
        if (!relation(s, ctx, seat, v as string)) return false;
        break;
      // engine 0.21.0: "each opponent who drew two or more cards this turn" / "had two or more lands enter ... this turn"
      case "cardsDrawnThisTurn":
        if (!compareNum(s, ctx, s.turnMemory.cardsDrawn?.[seat] ?? 0, v)) return false;
        break;
      case "landsEnteredThisTurn":
        if (!compareNum(s, ctx, s.turnMemory.landsEntered?.[seat] ?? 0, v)) return false;
        break;
      // engine 0.24.0 (119.1): "the player with the most life or tied for most life" among living players
      case "mostLife": {
        const top = Math.max(...living(s).map((p) => s.seats[p].life));
        if ((s.seats[seat].life === top) !== v) return false;
        break;
      }
      // engine 0.24.0: { is: $player, ... } checks a bound player
      case "is":
        if (!refsOf(s, ctx, v as Json).some((r) => "p" in r && r.p === seat)) return false;
        break;
      case "not":
        if (matchesPlayer(s, ctx, seat, v)) return false;
        break;
      case "anyOf":
        if (!(v as any[]).some((x) => matchesPlayer(s, ctx, seat, x))) return false;
        break;
      case "allOf":
        if (!(v as any[]).every((x) => matchesPlayer(s, ctx, seat, x))) return false;
        break;
      default:
        return false; // object-only fields never match a player
    }
  }
  return "kind" in sel || "player" in sel || "anyOf" in sel || "allOf" in sel || "is" in sel;
}

/** Everything a selector matches, in a stable order (players in turn order, then objects by zone). */
export function selectAll(s: GameState, ctx: EvalCtx, sel: any): Ref[] {
  const seen = new Set<string>();
  const out: Ref[] = [];
  for (const r of candidatesFor(s, ctx, sel)) {
    const k = refKey(r);
    if (seen.has(k)) continue;
    seen.add(k);
    if (matches(s, ctx, r, sel)) out.push(r);
  }
  return out;
}

function candidatesFor(s: GameState, ctx: EvalCtx, sel: any): Ref[] {
  if (!sel || typeof sel !== "object") return [];
  if (sel.is !== undefined) return refsOf(s, ctx, sel.is);
  const branches: any[] = [...(sel.anyOf ?? []), ...(sel.allOf ? [sel.allOf[0]] : [])];
  if (branches.length && !sel.zone && !sel.kind && !sel.player) return branches.flatMap((b) => candidatesFor(s, ctx, b));
  if (sel.kind === "player" || sel.player) return living(s).map((p) => ({ p }));
  const z = s.zones;
  const all = (ids: ObjectId[]) => ids.map((o) => ({ o }));
  const perSeat = (zone: "library" | "hand" | "graveyard") => s.seatOrder.flatMap((seat) => all(z[zone][seat] ?? []));
  const zone: string | undefined = sel.zone ?? (sel.kind === "spell" || sel.kind === "ability" ? "stack" : sel.kind === "card" ? undefined : "battlefield");
  switch (zone) {
    case "library":
    case "hand":
    case "graveyard":
      return perSeat(zone);
    case "stack":
      return all(z.stack);
    case "exile":
      return all(z.exile);
    case "command":
      return all(z.command);
    case "anywhere": // engine 0.22.0
      return [...all(z.battlefield), ...all(z.stack), ...perSeat("graveyard"), ...perSeat("hand"), ...perSeat("library"), ...all(z.exile), ...all(z.command)];
    case undefined:
      return [...perSeat("graveyard"), ...perSeat("hand"), ...perSeat("library"), ...all(z.exile), ...all(z.command)];
    default:
      return all(z.battlefield);
  }
}

// ---------------------------------------------------------------- object references

export function refsOf(s: GameState, ctx: EvalCtx, expr: Json | undefined): Ref[] {
  if (expr === undefined || expr === null) return [];
  if (typeof expr === "string") {
    if (expr === "self" || expr === "it") return [{ o: ctx.self }];
    if (expr.startsWith("$")) return valRefs(ctx.vars[expr.slice(1)]);
    return [];
  }
  if (Array.isArray(expr)) return expr.flatMap((e) => refsOf(s, ctx, e));
  if (typeof expr !== "object") return [];
  const e = expr as Record<string, any>;
  // a plain object reference, as a step the engine writes for itself carries it (castSpell's next pick, engine 0.26.0)
  if (typeof e.o === "number" && Object.keys(e).length === 1) return [{ o: e.o }];
  if ("select" in e) return selectAll(s, ctx, e.select);
  if ("minus" in e) {
    const [first, ...rest] = e.minus as Json[];
    const drop = new Set(rest.flatMap((r) => refsOf(s, ctx, r)).map(refKey));
    return refsOf(s, ctx, first).filter((r) => !drop.has(refKey(r)));
  }
  if ("union" in e) {
    const seen = new Set<string>();
    return (e.union as Json[]).flatMap((r) => refsOf(s, ctx, r)).filter((r) => (seen.has(refKey(r)) ? false : (seen.add(refKey(r)), true)));
  }
  if ("topOf" in e) {
    const seat = seatOf(s, ctx, e.topOf.library ?? "you");
    if (seat === null) return [];
    const n = e.topOf.count === undefined ? 1 : numberOf(s, ctx, e.topOf.count);
    return topOfLibrary(s, seat, n).map((o) => ({ o }));
  }
  if ("follow" in e) {
    const zone = e.to ?? e.in;
    return objIds(refsOf(s, ctx, e.follow))
      .map((id) => followId(ctx, id))
      .filter((id) => {
        const o = maybeObj(s, id);
        return o && (!zone || o.zone === zone);
      })
      .map((o) => ({ o }));
  }
  if ("attachedTo" in e) {
    return objIds(refsOf(s, ctx, e.attachedTo))
      .map((id) => maybeObj(s, id)?.attachedTo)
      .filter((x): x is number => typeof x === "number")
      .map((o) => ({ o }));
  }
  if ("first" in e) return refsOf(s, ctx, e.first).slice(0, 1);
  // engine 0.37.0 (113.7): "that ability's source": the source of abilities on the stack (Trickbind, Green Slime)
  if ("sourceOf" in e) return objIds(refsOf(s, ctx, e.sourceOf)).flatMap((id) => {
    const src = (maybeObj(s, id) ?? (s.lastKnownSpells ? pmapGet(s.lastKnownSpells, id) : undefined))?.ability?.source;
    return src !== undefined && maybeObj(s, src) ? [{ o: src }] : [];
  });
  if ("linked" in e) return linkedIds(s, ctx, e.linked).filter((id) => maybeObj(s, id)).map((o) => ({ o }));
  return [];
}

/** 607.2a: the objects a linked ability of `self` noted under this name (looking back if `self` has left). */
function linkedIds(s: GameState, ctx: EvalCtx, name: string): ObjectId[] {
  // The source may have moved since (a leaves-the-battlefield ability whose source is now in the graveyard,
  // 400.7e): the note is on the object it was, which `moved` leads back to.
  const was = [ctx.self, ...Object.entries(ctx.moved ?? {}).filter(([, to]) => to === ctx.self).map(([from]) => Number(from))];
  for (const id of was) {
    const o = maybeObj(s, id) ?? pmapGet(s.lastKnown, id);
    const ids = o?.linked?.[name];
    if (ids) return ids.map((x) => followId(ctx, x));
  }
  return [];
}

function followId(ctx: EvalCtx, id: number): number {
  let cur = id;
  for (let guard = 0; guard < 50 && ctx.moved?.[cur] !== undefined; guard++) cur = ctx.moved[cur];
  return cur;
}

export function valRefs(v: Val | undefined): Ref[] {
  if (!Array.isArray(v)) return [];
  if (v.length && Array.isArray(v[0])) return (v as Ref[][]).flat();
  return v as Ref[];
}

/** The top `n` cards of a library, top first. */
export function topOfLibrary(s: GameState, seat: Seat, n: number): ObjectId[] {
  const lib = s.zones.library[seat] ?? [];
  return lib.slice(Math.max(0, lib.length - n)).reverse();
}

// ---------------------------------------------------------------- players

/** 310.9 (engine 0.32.0): a battle's protector, or undefined for anything else. */
function battleProtector(s: GameState, id: ObjectId): Seat | undefined {
  const o = maybeObj(s, id);
  return o && o.zone === "battlefield" && o.protector !== undefined && chars(s, id).types.includes("Battle") ? o.protector : undefined;
}

export function seatOf(s: GameState, ctx: EvalCtx, expr: Json | undefined): Seat | null {
  if (expr === undefined || expr === "you") return ctx.controller;
  if (expr === "active") return s.turn.activeSeat;
  // engine 0.37.0 (303.4): "enchanted player": the player this Aura enchants (as it last was, if it has left)
  if (expr === "enchanted") {
    const o = maybeObj(s, ctx.self) ?? pmapGet(s.lastKnown, ctx.self);
    return o?.attachedPlayer ?? null;
  }
  if (expr === "defending") {
    // 506.2: the player this object attacks, or the controller of the planeswalker it attacks
    // engine 0.32.0 (310.9d, 508.5): or the protector of the battle it attacks
    // engine 0.35.0: for an Equipment or Aura, the creature it is attached to ("equipped creature attacks")
    const host = maybeObj(s, ctx.self)?.attachedTo;
    const t = s.combat?.attackers.find((a) => a.id === ctx.self)?.target ?? (host !== null && host !== undefined ? s.combat?.attackers.find((a) => a.id === host)?.target : undefined);
    if (!t) return null;
    return "p" in t ? t.p : battleProtector(s, t.o) ?? charsOf(s, t.o)?.controller ?? null;
  }
  if (typeof expr === "string" && expr.startsWith("$")) {
    const refs = valRefs(ctx.vars[expr.slice(1)]);
    const r = refs[0];
    if (!r) return null;
    if ("p" in r) return r.p;
    return charsOf(s, r.o)?.controller ?? null;
  }
  if (expr && typeof expr === "object" && !Array.isArray(expr)) {
    const e = expr as Record<string, Json>;
    if ("controllerOf" in e) {
      const r = refsOf(s, ctx, e.controllerOf)[0];
      if (!r) return null;
      if ("p" in r) return r.p;
      const o = maybeObj(s, r.o);
      if (o && o.zone !== "battlefield" && o.zone !== "stack") return o.owner;
      return charsOf(s, r.o)?.controller ?? null;
    }
    if ("ownerOf" in e) {
      const r = refsOf(s, ctx, e.ownerOf)[0];
      if (!r) return null;
      if ("p" in r) return r.p;
      // engine 0.24.0: a card that moved during this resolution still has its owner (108.3), even in a hidden zone
      // ("Shuffle Black Sun's Zenith into its owner's library")
      const moved = ctx.moved?.[r.o];
      return (maybeObj(s, r.o) ?? (moved !== undefined ? maybeObj(s, moved) : undefined))?.owner ?? null;
    }
  }
  return null;
}

/** A set of players, in turn order starting with the active player (APNAP, 101.4). */
export function seatsOf(s: GameState, ctx: EvalCtx, expr: Json | undefined): Seat[] {
  const order = apnap(s);
  if (expr === "each") return order;
  if (expr === "opponent" || expr === "opponents" || expr === "others") return order.filter((p) => p !== ctx.controller);
  if (Array.isArray(expr)) return expr.flatMap((e) => seatsOf(s, ctx, e));
  // engine 0.21.0 (115.1d): a variable holding several players ("any number of target players") means all of them, in APNAP order
  if (typeof expr === "string" && expr.startsWith("$")) {
    const refs = valRefs(ctx.vars[expr.slice(1)]);
    if (refs.length > 1 && refs.every((r) => "p" in r)) {
      const seats = new Set(refs.map((r) => (r as { p: Seat }).p));
      return order.filter((p) => seats.has(p));
    }
  }
  const one = seatOf(s, ctx, expr);
  return one === null || s.seats[one]?.lost ? [] : [one];
}

export function apnap(s: GameState): Seat[] {
  const live = living(s);
  const start = s.seatOrder.indexOf(s.turn.activeSeat);
  const order = [...s.seatOrder.slice(start), ...s.seatOrder.slice(0, start)];
  return order.filter((p) => live.includes(p));
}

/** engine 0.35.0: the players still in the game in turn order, starting with `first` (701.38a, "starting with you"). */
export function turnOrderFrom(s: GameState, first: Seat): Seat[] {
  const live = living(s);
  const start = Math.max(0, s.seatOrder.indexOf(first));
  return [...s.seatOrder.slice(start), ...s.seatOrder.slice(0, start)].filter((p) => live.includes(p));
}

// ---------------------------------------------------------------- numbers

export function numberOf(s: GameState, ctx: EvalCtx, expr: Json | undefined): number {
  if (expr === undefined || expr === null) return 0;
  if (typeof expr === "number") return expr;
  if (typeof expr === "boolean") return expr ? 1 : 0;
  if (typeof expr === "string") {
    const v = expr.startsWith("$") ? ctx.vars[expr.slice(1)] : undefined;
    if (typeof v === "number") return v;
    if (typeof v === "boolean") return v ? 1 : 0;
    return valRefs(v).length;
  }
  if (Array.isArray(expr)) return 0;
  const e = expr as Record<string, any>;
  const key = Object.keys(e).find((k) => k !== "lki")!;
  const arg = e[key];
  const firstChars = () => {
    const r = refsOf(s, ctx, arg).find(isObjRef);
    if (!r) return null;
    // engine 0.37.0 (608.2h): with `lki: true`, an object that moved to a new zone (a dies trigger's own source,
    // 400.7e) is read as it last existed in its old zone, counters and effects included, not as the new card
    if (e.lki === true && ctx.moved) {
      const old = Object.entries(ctx.moved).find(([, n]) => n === r.o);
      const c = old ? pmapGet(s.lki, Number(old[0])) : undefined;
      if (c) return c;
    }
    return charsOf(s, r.o);
  };
  switch (key) {
    case "count":
      return countOf(s, ctx, arg);
    case "devotion":
      // 700.5a: devotion to two colors counts each symbol once, even a hybrid one with both
      return Array.isArray(arg) ? devotion(s, ctx.controller, arg.map((c: string) => COLOR_CODE[c] ?? c)) : devotion(s, ctx.controller, COLOR_CODE[arg] ?? arg);
    case "x":
      return ctx.x;
    case "domain": {
      // 207.2c (engine 0.35.0): domain: the number of basic land types among lands that player controls
      const seat = seatOf(s, ctx, arg === true ? "you" : arg);
      if (seat === null) return 0;
      const types = new Set<string>();
      for (const id of s.zones.battlefield) {
        const c = chars(s, id);
        if (c.controller === seat && c.types.includes("Land")) for (const t of c.subtypes) if (["Plains", "Island", "Swamp", "Mountain", "Forest"].includes(t)) types.add(t);
      }
      return types.size;
    }
    case "timesSquadPaid": {
      // 702.157a (engine 0.35.0): how many times its squad cost was paid
      const w = ctx.castWith.find((x) => x.startsWith("squads:"));
      return w ? Number(w.slice(7)) : 0;
    }
    case "timesKicked": {
      // 702.33c (engine 0.18.0): how many times a multikicker spell was kicked (castWith carries "kicks:N")
      const w = ctx.castWith.find((x) => x.startsWith("kicks:"));
      return w ? Number(w.slice(6)) : 0;
    }
    case "power":
      return firstChars()?.power ?? 0;
    case "toughness":
      return firstChars()?.toughness ?? 0;
    case "manaValue":
      return firstChars()?.manaValue ?? 0;
    case "paidCount": {
      // engine 0.27.0 (118.3): how many objects that spell's costs sacrificed (discarded, ...) as it was cast
      const a = arg as JsonObject;
      const id = objIds(objectsOf(s, ctx, a.of as Json))[0];
      const o = id === undefined ? undefined : maybeObj(s, id);
      return o?.paid?.[a.kind as string]?.length ?? 0;
    }
    case "totalPower":
      // "the total power of creatures you control" (Ghalta): negative power counts as 0 here, as a sum of costs
      return objIds(objectsOf(s, ctx, arg)).reduce((n, id) => n + Math.max(0, charsOf(s, id)?.power ?? 0), 0);
    case "totalToughness":
      // engine 0.34.0: "the total toughness of creatures you control"
      return objIds(objectsOf(s, ctx, arg)).reduce((n, id) => n + Math.max(0, charsOf(s, id)?.toughness ?? 0), 0);
    case "totalManaValue":
      // 202.3: "the total mana value of other permanents you control" (Summon: Bahamut)
      return objIds(objectsOf(s, ctx, arg)).reduce((n, id) => n + (charsOf(s, id)?.manaValue ?? 0), 0);
    case "cardTypes": {
      // 205.2a: "the number of card types among cards in your graveyard" (delirium): each card type counts once
      const CARD_TYPES = ["Artifact", "Battle", "Creature", "Enchantment", "Instant", "Kindred", "Land", "Planeswalker", "Sorcery"];
      const seen = new Set<string>();
      for (const id of objIds(objectsOf(s, ctx, arg))) for (const t of charsOf(s, id)?.types ?? []) if (CARD_TYPES.includes(t)) seen.add(t);
      return seen.size;
    }
    case "colorsAmong":
      // engine 0.16.0: "for each color among permanents you control" (105.2, each color counts once)
      return colorsAmong(s, ctx, arg).length;
    case "greatestToughness": {
      // engine 0.15.0: like greatestPower, for toughness (Last March of the Ents)
      const ts = objIds(objectsOf(s, ctx, arg)).map((id) => charsOf(s, id)?.toughness ?? 0);
      return ts.length ? Math.max(...ts) : 0;
    }
    case "greatestPower": {
      // 0 with no creatures; otherwise the real greatest, which can be negative (Overwhelming Stampede's +X/+X)
      const powers = objIds(objectsOf(s, ctx, arg)).map((id) => charsOf(s, id)?.power ?? 0);
      return powers.length ? Math.max(...powers) : 0;
    }
    case "add":
      return (arg as Json[]).reduce((n: number, x) => n + numberOf(s, ctx, x), 0);
    case "times":
      return (arg as Json[]).reduce((n: number, x) => n * numberOf(s, ctx, x), 1);
    case "minus": {
      const [a, ...rest] = (arg as Json[]).map((x) => numberOf(s, ctx, x));
      return rest.reduce((n, x) => n - x, a);
    }
    case "manaSpent": {
      // 601.2h: the mana spent to cast it, or only one type of it (adamant counts each color); a permanent keeps it (castInfo)
      const of = arg && typeof arg === "object" && !Array.isArray(arg) && "of" in arg ? (arg as any).of : arg;
      const color = arg && typeof arg === "object" && !Array.isArray(arg) && "of" in arg ? ((arg as any).color as ManaType | undefined) : undefined;
      const r = refsOf(s, ctx, of).find(isObjRef);
      const o = r ? maybeObj(s, r.o) ?? pmapGet(s.lastKnown, r.o) : undefined;
      const spent = o?.castInfo?.spent ?? {};
      // 702.119a converge: "the number of colors of mana spent"
      if (arg && typeof arg === "object" && !Array.isArray(arg) && (arg as any).colors === true) return (["W", "U", "B", "R", "G"] as const).filter((k) => (spent[k] ?? 0) > 0).length;
      return color ? spent[color] ?? 0 : Object.values(spent).reduce((n: number, v) => n + (v ?? 0), 0);
    }
    case "halfUp": // 107.1a: "half ..., rounded up"
      return Math.ceil(numberOf(s, ctx, arg) / 2);
    case "halfDown":
      return Math.floor(numberOf(s, ctx, arg) / 2);
    case "min":
      return Math.min(...(arg as Json[]).map((x) => numberOf(s, ctx, x)));
    case "max":
      return Math.max(...(arg as Json[]).map((x) => numberOf(s, ctx, x)));
    case "distinct": {
      // engine 0.17.0: different values among those objects (coven: three or more different powers; 201.2 names)
      const by = (arg as { by: "power" | "toughness" | "name" | "manaValue" }).by;
      return new Set(objIds(objectsOf(s, ctx, (arg as { of: Json }).of)).map((id) => charsOf(s, id)?.[by])).size;
    }
    case "greatest": {
      // engine 0.17.0: the number for each of those players, the highest (0 with no players)
      const g = arg as { players?: Json; as: string; of: Json };
      const vals = seatsOf(s, ctx, g.players ?? "each").map((p) => numberOf(s, { ...ctx, vars: { ...ctx.vars, [g.as]: [{ p }] } }, g.of));
      return vals.length ? Math.max(...vals) : 0;
    }
    case "resolvedThisTurn": {
      // engine 0.17.0: how many times this ability has resolved this turn, this time included
      const n = ctx.vars.__resolvedThisTurn;
      return typeof n === "number" ? n : 0;
    }
    case "commanderCasts": {
      // 903.8 (engine 0.22.0): the times a commander has been cast from the command zone this game (Opal Palace)
      const r = refsOf(s, ctx, arg).find(isObjRef);
      const o = r ? maybeObj(s, r.o) ?? pmapGet(s.lastKnown, r.o) : undefined;
      return o ? s.gameMemory.commanderCasts[o.cardId] ?? 0 : 0;
    }
    case "chosenNumber":
      // engine 0.20.0, 607.2d: "the chosen number" (Talion, the Kindly Lord): the number its source chose
      return chosenOf(s, ctx.self)?.number ?? 0;
    case "startingLife":
      // 103.4: the starting life total (40 in Commander, 903.7)
      return s.table.startingLife;
    case "playersInGame":
      // engine 0.24.0 (102.1, 800.4a): the players still in the game
      return living(s).length;
    case "opponentsAttacked": {
      // engine 0.34.0 (702.121a, melee): opponents you attacked with a creature this combat
      const seats = new Set<number>();
      for (const a of s.combat?.attackers ?? []) if ("p" in a.target && a.target.p !== ctx.controller && maybeObj(s, a.id) && chars(s, a.id).controller === ctx.controller) seats.add(a.target.p);
      return seats.size;
    }
    case "castThisGame": {
      // engine 0.26.0 (601.2i): how many spells with this name you've cast this game (this one included while it's on the stack or resolving)
      const want = String(arg).toLowerCase();
      return (s.gameMemory.castNames?.[ctx.controller] ?? []).filter((n) => n.toLowerCase() === want).length;
    }
    case "turnsTaken": {
      // engine 0.17.0: how many turns that player has begun this game, counting the current one
      const seat = seatOf(s, ctx, arg);
      return seat === null ? 0 : s.gameMemory.turnsTaken[seat] ?? 0;
    }
    case "librarySize": {
      const seat = seatOf(s, ctx, arg);
      return seat === null ? 0 : s.zones.library[seat]?.length ?? 0;
    }
    case "speed": {
      // 702.179f (engine 0.28.0): a player's speed, 0 when they have none
      const seat = seatOf(s, ctx, arg);
      return seat === null ? 0 : s.seats[seat]?.speed ?? 0;
    }
    case "graveyardSize": {
      // engine 0.25.0: "the number of cards in [a player's] graveyard"
      const seat = seatOf(s, ctx, arg);
      return seat === null ? 0 : s.zones.graveyard[seat]?.length ?? 0;
    }
    case "handSize": {
      const seat = seatOf(s, ctx, arg);
      return seat === null ? 0 : s.zones.hand[seat]?.length ?? 0;
    }
    case "life": {
      const seat = seatOf(s, ctx, arg);
      return seat === null ? 0 : s.seats[seat].life;
    }
    case "commanderColors": {
      // 903.4: the number of colors in that player's commanders' color identity (0 with no commander, 903.4f)
      const seat = seatOf(s, ctx, arg);
      return seat === null ? 0 : commanderColors(s, seat).length;
    }
    case "counters":
      // 608.2h: an object that left the battlefield is read as it last existed there (its counters then)
      // engine 0.15.0: kind "any" counts every counter of every kind (122.1, "for each counter on it")
      return refsOf(s, ctx, arg.on).reduce((n, r) => {
        // engine 0.18.0: a player's counters too (122.1: poison, experience, energy)
        const c = "p" in r ? { ...(s.seats[r.p]?.counters ?? {}), poison: s.seats[r.p]?.poison ?? 0 } : ((maybeObj(s, r.o) ?? pmapGet(s.lastKnown, r.o))?.counters ?? {});
        return n + (arg.kind === "any" ? Object.values(c).reduce((a: number, b) => a + Math.max(0, b ?? 0), 0) : c[arg.kind] ?? 0);
      }, 0);
    case "spellsCast": {
      const seat = seatOf(s, ctx, arg);
      return seat === null ? 0 : s.turnMemory.spellsCast[seat] ?? 0;
    }
    case "cardsDrawn": {
      // 121.2: cards this player has drawn this turn
      const seat = seatOf(s, ctx, arg);
      return seat === null ? 0 : s.turnMemory.cardsDrawn?.[seat] ?? 0;
    }
    case "castThisTurn": {
      // spells cast this turn, as they were when cast (601.2i); "before" = cast earlier than that spell
      let list = s.turnMemory.casts ?? [];
      if (arg.before !== undefined) {
        const ids = objIds(refsOf(s, ctx, arg.before));
        const at = list.findIndex((c) => ids.includes(c.object));
        list = at < 0 ? list : list.slice(0, at);
      }
      if (arg.by === "opponents") list = list.filter((c) => c.seat !== ctx.controller); // engine 0.15.0: "an opponent has cast"
      else if (arg.by !== undefined && arg.by !== "anyone") {
        const seat = seatOf(s, ctx, arg.by);
        list = list.filter((c) => c.seat === seat);
      } else if (arg.by === undefined) list = list.filter((c) => c.seat === ctx.controller);
      const typed = (c: { types: string[] }, ts: Json) => (ts as string[]).some((t) => c.types.some((x) => x.toLowerCase() === t.toLowerCase()));
      if (Array.isArray(arg.types)) list = list.filter((c) => typed(c, arg.types));
      if (Array.isArray(arg.notTypes)) list = list.filter((c) => !typed(c, arg.notTypes));
      // engine 0.35.0: castThisTurn { subtypes } ("Otter spells you've cast this turn")
      if (Array.isArray(arg.subtypes)) list = list.filter((c) => (arg.subtypes as string[]).some((t) => (c.subtypes ?? []).includes(t)));
      if (Array.isArray(arg.colors)) list = list.filter((c) => (arg.colors as string[]).some((x) => (c.colors as string[]).includes(x)));
      return arg.sum === "manaValue" ? list.reduce((n, c) => n + c.manaValue, 0) : list.length;
    }
    case "enteredThisTurn": {
      // engine 0.34.0: permanents that entered the battlefield this turn and fit the selector, counting ones that have
      // since left (by their last known information)
      const sel = (arg && typeof arg === "object" ? arg : {}) as JsonObject;
      const { zone: _z, ...rest } = sel;
      void _z;
      return (s.turnMemory.entered ?? []).filter((id) => (maybeObj(s, id)?.zone === "battlefield" ? matches(s, ctx, { o: id }, rest) : matchesLki(s, ctx, id, { ...rest, lki: true }))).length;
    }
    case "lifeGained":
    case "lifeLost":
    case "damageTaken":
    case "tokensCreated": {
      // 119.3, 120.3, 111.1: this turn, for one player (turn-memory.ts)
      // engine 0.24.0: "opponents" / "each" adds up those players ("1 life your opponents have lost this turn")
      if (arg === "opponents" || arg === "each") return seatsOf(s, ctx, arg).reduce((n, p) => n + (s.turnMemory[key as "lifeGained"]?.[p] ?? 0), 0);
      const seat = seatOf(s, ctx, arg);
      return seat === null ? 0 : s.turnMemory[key as "lifeGained"]?.[seat] ?? 0;
    }
    case "damageDealtThisTurn": {
      // 120.1 (engine 0.29.0): damage dealt this turn by sources a player controlled, of a color, combat or not
      // ("if red sources you controlled dealt 4 or more noncombat damage this turn")
      const seat = seatOf(s, ctx, arg.by ?? "you");
      const color = typeof arg.color === "string" ? (({ white: "W", blue: "U", black: "B", red: "R", green: "G" }) as Record<string, string>)[arg.color] ?? arg.color : undefined;
      return (s.turnMemory.damageDealt ?? []).filter((d) => d.controller === seat && (color === undefined || d.colors.includes(color)) && (arg.combat === undefined || d.combat === arg.combat)).reduce((n, d) => n + d.amount, 0);
    }
    case "timesAttacked":
      // 508.1 (engine 0.24.0): how many times this turn it was declared as an attacker ("for the first time each turn")
      return objIds(refsOf(s, ctx, arg)).reduce((n, id) => n + timesAttacked(s, id), 0);
    case "attackersThisTurn": {
      // 508.1: creatures this player attacked with this turn ("if you attacked with three or more creatures this turn")
      const seat = seatOf(s, ctx, arg);
      return seat === null ? 0 : attackersThisTurn(s, seat).length;
    }
    case "creaturesDied": {
      // 700.4: creatures that died this turn (true: anyone's; a player: ones that player controlled; tokens: false leaves tokens out)
      const spec = arg && typeof arg === "object" && !Array.isArray(arg) ? arg : { controller: arg };
      const seat = spec.controller === true || spec.controller === undefined ? null : seatOf(s, ctx, spec.controller);
      return (s.turnMemory.died ?? []).filter((d) => (seat === null || d.controller === seat) && (spec.tokens !== false || !d.token)).length;
    }
    case "greatestManaValue": {
      // 202.3: the greatest mana value among those objects (0 with none)
      const mvs = objIds(objectsOf(s, ctx, arg)).map((id) => charsOf(s, id)?.manaValue ?? 0);
      return mvs.length ? Math.max(...mvs) : 0;
    }
    case "turnCount":
      // engine 0.36.0: what happened this turn (or last turn) by turn memory (turnCount below)
      return turnCount(s, ctx, arg as JsonObject);
    case "castLastTurn": {
      // engine 0.36.0: spells cast last turn ("if no spells were cast last turn", werewolves): by anyone, or one player
      const m = s.turnMemory.lastTurn;
      if (!m) return 0;
      if (arg === true || arg === "anyone") return Object.values(m.spellsCast).reduce((a, b) => a + b, 0);
      const seat = seatOf(s, ctx, arg);
      return seat === null ? 0 : m.spellsCast[seat] ?? 0;
    }
    case "stormCount": // 702.40a: spells cast before this one this turn, by anyone
      return Math.max(0, Object.values(s.turnMemory.spellsCast).reduce((a, b) => a + b, 0) - 1);
  }
  return 0;
}

function countOf(s: GameState, ctx: EvalCtx, arg: any): number {
  return objectsOf(s, ctx, arg).length;
}

/** A count's argument: objects (a variable, a list, select / minus / union ...) or a bare selector. */
function objectsOf(s: GameState, ctx: EvalCtx, arg: any): Ref[] {
  if (typeof arg === "string" || Array.isArray(arg)) return refsOf(s, ctx, arg);
  // engine 0.33.0: `attachedTo` beside selector fields ({ attachedTo: "self", subtype: "Aura" }) is a selector field
  // ("Auras attached to it"); alone it is the object reference "what it is attached to"
  if (arg && typeof arg === "object" && (["minus", "union", "select", "topOf", "follow", "first"].some((k) => k in arg) || ("attachedTo" in arg && Object.keys(arg).length === 1))) return refsOf(s, ctx, arg);
  return selectAll(s, ctx, arg);
}

/** engine 0.16.0: the colors among those objects (105.2), in WUBRG order; colorless adds none. */
export function colorsAmong(s: GameState, ctx: EvalCtx, arg: Json): Color[] {
  const seen = new Set<Color>();
  for (const id of objIds(objectsOf(s, ctx, arg))) for (const c of charsOf(s, id)?.colors ?? []) seen.add(c);
  return WUBRG.filter((c) => seen.has(c));
}

/** 700.5: devotion to a color = mana symbols of that color (hybrid counts) in the costs of permanents you control. */
export function devotion(s: GameState, seat: Seat, color: string | string[]): number {
  const colors = Array.isArray(color) ? color : [color];
  let n = 0;
  for (const id of s.zones.battlefield) {
    const c = chars(s, id);
    if (c.controller !== seat || !c.manaCost) continue;
    for (const m of c.manaCost.matchAll(/\{([^}]+)\}/g)) if (m[1].split("/").some((x) => colors.includes(x))) n++;
  }
  return n;
}

// ---------------------------------------------------------------- conditions

/**
 * engine 0.36.0: counts what happened this turn from turn memory. `of`:
 * - "moves": zone changes ({ from, to, player: controller as it left the battlefield, else owner; owner; types; token })
 * - "sacrifices" (player = who sacrificed; types; token), "discards" (player), "mills" (player = owner),
 * - "searches" (player = who searched; library), "counters" (amount; player = who put them; kind; onPlayer: true),
 * - "damage" (amount; player = source's controller; to: you / opponents / each / $p; combat; types),
 *   with distinctTargets: true the number of different players dealt it (Tymna).
 * lastTurn: true reads last turn instead.
 */
function turnCount(s: GameState, ctx: EvalCtx, a: JsonObject): number {
  const m = a.lastTurn === true ? s.turnMemory.lastTurn : s.turnMemory;
  if (!m) return 0;
  const who = (seat: Seat, rel: Json | undefined) => rel === undefined || rel === "each" || rel === "anyone" || (rel === "opponents" ? seat !== ctx.controller : relation(s, ctx, seat, rel as string));
  const typed = (types: string[], want: Json | undefined) => want === undefined || lower(want).some((t) => types.some((x) => x.toLowerCase() === t));
  const tokenOk = (token: boolean) => a.token === undefined || a.token === token;
  switch (a.of) {
    case "moves":
      return (m.moves ?? []).filter((x) => (a.from === undefined || zoneIn(x.from, a.from)) && (a.to === undefined || zoneIn(x.to, a.to)) && who(x.controller, a.player) && who(x.owner, a.owner) && typed(x.types, a.types) && (a.notTypes === undefined || !typed(x.types, a.notTypes)) && (a.subtypes === undefined || lower(a.subtypes).some((t) => x.subtypes.some((y) => y.toLowerCase() === t))) && tokenOk(x.token)).length;
    case "sacrifices":
      return (m.sacrificed ?? []).filter((x) => who(x.seat, a.player) && typed(x.types, a.types) && (a.subtypes === undefined || lower(a.subtypes).some((t) => x.subtypes.some((y) => y.toLowerCase() === t))) && tokenOk(x.token)).length;
    case "discards":
      return Object.entries(m.discards ?? {}).filter(([p]) => who(Number(p) as Seat, a.player)).reduce((n, [, k]) => n + k, 0);
    case "mills":
      return (m.moves ?? []).filter((x) => (m.milled ?? []).includes(x.o) && who(x.owner, a.player) && typed(x.types, a.types)).length;
    case "searches":
      return (m.searched ?? []).filter((x) => who(x.seat, a.player) && who(x.library, a.library)).length;
    case "counters":
      return (m.countersPut ?? []).filter((x) => (a.kind === undefined || x.kind === a.kind) && (a.onPlayer === undefined || (x.o === null) === a.onPlayer) && (a.player === undefined || (x.by !== undefined && who(x.by, a.player)))).reduce((n, x) => n + x.amount, 0);
    case "damage": {
      const list = (m.damageLog ?? []).filter((d) => who(d.controller, a.player) && (a.combat === undefined || d.combat === a.combat) && typed(d.types, a.types) && (a.subtypes === undefined || lower(a.subtypes).some((t) => d.subtypes.some((y) => y.toLowerCase() === t))) && (a.to === undefined || ("p" in d.to && who(d.to.p, a.to))) && (a.toPlayers !== true || "p" in d.to));
      if (a.distinctTargets === true) return new Set(list.filter((d) => "p" in d.to).map((d) => (d.to as { p: Seat }).p)).size;
      return list.reduce((n, d) => n + d.amount, 0);
    }
  }
  return 0;
}

export function test(s: GameState, ctx: EvalCtx, cond: Json | undefined): boolean {
  if (cond === undefined) return true;
  if (typeof cond === "string") {
    const v = ctx.vars[cond.slice(1)];
    if (typeof v === "boolean") return v;
    if (typeof v === "number") return v > 0;
    return valRefs(v).length > 0;
  }
  const e = cond as Record<string, any>;
  const [k] = Object.keys(e);
  const arg = e[k];
  switch (k) {
    case "compare":
      return cmp(numberOf(s, ctx, arg[0]), arg[1], numberOf(s, ctx, arg[2]));
    case "exists":
      return selectAll(s, ctx, arg).length > 0;
    case "doneThisTurn":
      // engine 0.16.0: this source's "do this only once each turn" was done this turn (Carpet of Flowers' "if you haven't")
      return s.turnMemory.activated.includes(`once:${ctx.self}`) === (arg !== false);
    case "zoneOf": {
      const r = refsOf(s, ctx, arg.object).find(isObjRef);
      return !!r && maybeObj(s, r.o)?.zone === arg.is;
    }
    case "castWith":
      return ctx.castWith.includes(arg);
    case "equals": {
      // engine 0.27.0: a chosen word bound by a choose step is this word ("each player who chose fame")
      const [v, w] = arg as [string, string];
      return ctx.vars[v.slice(1)] === w;
    }
    case "chosenOption":
      // engine 0.17.0, 607.2d: the source's chosen option is this word (Sieges: "Khans" / "Dragons")
      return chosenOf(s, ctx.self)?.option === arg;
    case "wasCast":
      // engine 0.20.0, 601.2: "if you cast it" (The One Ring): it was cast, from any zone (a copy never was, 707.10)
      // engine 0.36.0: a static ability's `if` has no castWith words; it reads the permanent's own cast record
      return (ctx.castWith.some((w) => w.startsWith("from:")) || (ctx.castWith.length === 0 && wasCastSelf(s, ctx.self))) === (arg !== false);
    case "castFrom": {
      // engine 0.17.0, 601.2a: cast from that zone (the castWith words carry "from:<zone>")
      const from = ctx.castWith.find((w) => w.startsWith("from:"))?.slice(5);
      return from !== undefined && zoneIn(from, arg);
    }
    case "isTurnOf":
      return seatOf(s, ctx, arg) === s.turn.activeSeat;
    case "combatPhaseOf":
      // engine 0.15.0, 506.1: "if it's your combat phase": that player's turn, in one of the combat steps
      return seatOf(s, ctx, arg) === s.turn.activeSeat && ["beginCombat", "declareAttackers", "declareBlockers", "combatDamage", "endCombat"].includes(s.turn.step);
    case "duringStep": {
      // engine 0.35.0: the current step is one of these (and, with player, it's that player's turn)
      const a = arg as JsonObject;
      const steps = (Array.isArray(a.step) ? a.step : [a.step]) as string[];
      const cur = s.turn.step as string;
      const combatSteps = ["beginCombat", "declareAttackers", "declareBlockers", "combatDamage", "endCombat"];
      const inStep = steps.some((x) => x === cur || (x === "main" && (cur === "main1" || cur === "main2")) || (x === "combat" && combatSteps.includes(cur)));
      return inStep && (a.player === undefined || seatOf(s, ctx, a.player) === s.turn.activeSeat);
    }
    case "mainPhaseOf":
      // engine 0.24.0, 505.1: "if it's your main phase": that player's turn, in a main phase
      return seatOf(s, ctx, arg) === s.turn.activeSeat && (s.turn.step === "main1" || s.turn.step === "main2");
    case "samePlayer": {
      // "an opponent other than defending player": two player references name the same player
      const [a, b] = arg as Json[];
      const x = seatOf(s, ctx, a);
      return x !== null && x === seatOf(s, ctx, b);
    }
    case "harnessed":
    case "solved": {
      // 701.64b, 720.3b (engine 0.28.0): "if this permanent is harnessed" / "if this Case is solved"
      const ids = objIds(refsOf(s, ctx, arg));
      return ids.length > 0 && ids.every((id) => !!maybeObj(s, id)?.[k as "harnessed" | "solved"]);
    }
    case "monarch": {
      // 726.1 (engine 0.25.0): "if you're the monarch"
      const seat = seatOf(s, ctx, arg);
      return seat !== null && monarchOf(s) === seat;
    }
    case "cityBlessing": {
      // 702.131: "as long as you have the city's blessing"
      const seat = seatOf(s, ctx, arg);
      return seat !== null && !!s.seats[seat].cityBlessing;
    }
    case "attacked": {
      // 508.1: "if you attacked this turn" (raid): that player declared one or more attackers this turn
      const seat = seatOf(s, ctx, arg);
      return seat !== null && attackersThisTurn(s, seat).length > 0;
    }
    case "initiative": {
      // 727.1 (engine 0.36.0): "if you have the initiative"
      const seat = seatOf(s, ctx, arg);
      return seat !== null && initiativeOf(s) === seat;
    }
    case "completedDungeon": {
      // 309.7 (engine 0.36.0): "if you've completed a dungeon" / "if you haven't completed Tomb of Annihilation"
      const spec: JsonObject = arg && typeof arg === "object" && !Array.isArray(arg) ? (arg as JsonObject) : { player: arg };
      const seat = seatOf(s, ctx, spec.player ?? "you");
      const done = seat === null ? [] : s.gameMemory.dungeonsCompleted?.[seat] ?? [];
      return typeof spec.name === "string" ? done.includes(spec.name) : done.length > 0;
    }
    case "thisTurn":
      // engine 0.36.0: something happened this turn ({ thisTurn: <turnCount spec> }: one or more)
      return turnCount(s, ctx, arg as JsonObject) > 0;
    case "descended": {
      // 700.11 (engine 0.30.0): "if you descended this turn": a permanent card was put into that player's graveyard
      const seat = seatOf(s, ctx, arg);
      return seat !== null && !!s.turnMemory.descended?.includes(seat);
    }
    case "exertedThisTurn": {
      // 701.43 (engine 0.23.0): "if this creature hasn't been exerted this turn" (with not)
      const ids = objIds(refsOf(s, ctx, arg));
      return ids.length > 0 && ids.every((id) => (s.turnMemory.exerted ?? []).includes(id));
    }
    case "controlSinceUpkeep": {
      // 702.30a (engine 0.21.0): "if this permanent came under your control since the beginning of your last upkeep":
      // it entered or changed control at or after that mark. During its controller's own upkeep, "your last upkeep"
      // is the one before this one.
      const r = refsOf(s, ctx, arg).find(isObjRef);
      const o = r ? maybeObj(s, r.o) : undefined;
      if (!o || o.zone !== "battlefield") return false;
      const seat = ctx.controller;
      const marks = s.seats[seat].upkeepMarks;
      if (!marks) return true; // no upkeep of yours yet this game
      const inOwnUpkeep = s.turn.activeSeat === seat && s.turn.step === "upkeep";
      const mark = inOwnUpkeep ? marks[0] : marks[1];
      return (o.controlSince ?? o.timestamp) >= mark;
    }
    case "firstCombatPhase":
      // 505.1, 506.1: counted as each combat phase begins
      return ((s.turn.combats ?? 0) <= 1) === arg;
    case "and":
      return (arg as Json[]).every((c) => test(s, ctx, c));
    case "or":
      return (arg as Json[]).some((c) => test(s, ctx, c));
    case "not":
      return !test(s, ctx, arg);
    case "anyPlayer":
    case "eachPlayer": {
      // "if an opponent controls more lands than you" (Land Tax): one player at a time, bound as `as`
      const seats = seatsOf(s, ctx, arg.players ?? "opponents");
      const one = (p: Seat) => test(s, { ...ctx, vars: { ...ctx.vars, [arg.as]: [{ p }] } }, arg.if);
      return k === "anyPlayer" ? seats.some(one) : seats.every(one);
    }
  }
  return false;
}

/** engine 0.17.0: does a zone fit a zone, a list of zones, or { not: zone }? */
export function zoneIn(zone: string, v: any): boolean {
  if (typeof v === "string") return zone === v;
  if (Array.isArray(v)) return v.includes(zone);
  return !!v && typeof v === "object" && typeof v.not === "string" && zone !== v.not;
}
