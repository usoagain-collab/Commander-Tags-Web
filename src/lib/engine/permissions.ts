// Permissions to cast spells or play lands from somewhere other than the hand (601.3, 305.1, 116.2a), and to
// cast them without paying their mana cost (118.9). They come from two places:
//   - static abilities: { permission: { from, what, select, turn, limit, free } } (Crucible of Worlds,
//     Lurrus, Muldrotha, Omniscience; `castFrom` is the older spelling of `from` with what: "spells");
//   - effects made by a resolving spell or ability (the grantPermission block): "you may play those cards this
//     turn" (Jeska's Will, Bonehoard Dracosaur), fixed to the objects found as it resolved (611.2c). An object
//     that changes zones is a new object (400.7), so the permission no longer covers it.
// "As though it had flash" (702.8a, 601.3e) is a rule change read through `rulesInForce`.
/* eslint-disable @typescript-eslint/no-explicit-any -- scripts are checked by validate.ts before they get here */

import { castableFaces, playableLandFaces } from "./cards";
import { chars, rulesInForce } from "./chars";
import { matches, test, topOfLibrary, type EvalCtx } from "./lang/eval";
import { maybeObj, obj } from "./state";
import type { GameState, ObjectId, Seat } from "./types";
import type { JsonObject } from "./lang/script-types";

export type Permission = {
  from?: string | string[];
  castFrom?: string | string[];
  what?: "spells" | "lands" | "cards";
  select?: any;
  turn?: "yours";
  limit?: "oncePerTurn" | "eachPermanentType";
  free?: boolean;
  /** Granted by an effect: exactly these objects (611.2c), and the player who may use it. */
  objects?: ObjectId[];
  player?: Seat;
  /** 702.185a (warp): only on turns after this one. */
  afterTurn?: number;
  /** 609.4b (engine 0.18.0): mana may be spent as though it were mana of any color to cast it (Grenzo). */
  anyColor?: boolean;
  /** 609.4b (engine 0.26.0): mana of any type can be spent to cast it, colorless included (Hostage Taker). */
  anyType?: boolean;
  /**
   * 118.9, 118.9b (engine 0.22.0): "If you cast a spell this way, pay life equal to its mana value rather than pay its
   * mana cost" (Bolas's Citadel, Valgavoth): a spell cast by this permission must use that alternative cost (via "payLife").
   */
  payLife?: boolean;
  /**
   * 118.9 (engine 0.29.0): "its owner may cast it for {2} rather than its mana cost" (airbend, 701.65a): a cast by this
   * permission pays this cost instead of the mana cost.
   */
  altCost?: string;
  /** engine 0.29.0 (601.3): cards in any player's graveyard or exile, not only the permitted player's own ("from any graveyard"). */
  anyOwner?: boolean;
  /** engine 0.29.0 (614.1a): "If a spell cast this way would be put into a graveyard, exile it instead." */
  exileAfter?: boolean;
  /** 118.8 (engine 0.29.0): an additional cost a spell cast by this permission must pay ("by sacrificing a land"). */
  additional?: unknown;
  /** 702.170d (engine 0.29.0): a plotted card is cast only as a sorcery. */
  asSorcery?: boolean;
  /** engine 0.22.0: the permission works only for the objects the source's linked ability noted under this name (607.2a). */
  linked?: string;
};

type Found = { p: Permission; controller: Seat; source: ObjectId; key: string };

const PERMANENT_TYPES = ["Artifact", "Battle", "Creature", "Enchantment", "Land", "Planeswalker"];

/** Every permission in force: static abilities on the battlefield and emblems, then effects. */
export function permissionsInForce(s: GameState): Found[] {
  const out: Found[] = [];
  for (const src of [...s.zones.battlefield, ...s.zones.command]) {
    const o = maybeObj(s, src);
    if (!o || o.status.phasedOut || (o.zone === "command" && o.def.layout !== "emblem")) continue;
    const c = chars(s, src);
    // 723.3c (engine 0.31.0): a prepared permanent's controller may cast the copy of its prepare spell
    if (o.prepared !== undefined) out.push({ p: { objects: [o.prepared], what: "spells" }, controller: c.controller, source: src, key: `prep:${o.cardId}` });
    for (const inst of c.abilities) {
      if (inst.ability.kind !== "static" || !Array.isArray(inst.ability.effects)) continue;
      const hasPerm = (inst.ability.effects as any[]).some((e) => e?.permission);
      if (!hasPerm) continue;
      const ctx: EvalCtx = { controller: c.controller, self: src, vars: {}, x: 0, castWith: [] };
      if (inst.ability.if !== undefined && !test(s, ctx, inst.ability.if)) continue; // 611.3a
      (inst.ability.effects as any[]).forEach((e, i) => {
        if (e?.permission) out.push({ p: e.permission as Permission, controller: c.controller, source: src, key: `perm:${o.cardId}:${inst.key}:${i}` });
      });
    }
  }
  // 113.6b, 601.3 (engine 0.22.0): "You may cast this card from your graveyard as long as ..." (Gravecrawler): a
  // static ability that says it works in the graveyard, read from the card there (its `select` is usually { is: "self" })
  for (const seat of s.seatOrder)
    for (const src of s.zones.graveyard[seat] ?? []) {
      const o = maybeObj(s, src);
      if (!o) continue;
      const c = chars(s, src);
      for (const inst of c.abilities) {
        if (inst.ability.kind !== "static" || inst.ability.zone !== "graveyard" || !Array.isArray(inst.ability.effects)) continue;
        if (!(inst.ability.effects as any[]).some((e) => e?.permission)) continue;
        const ctx: EvalCtx = { controller: o.owner, self: src, vars: {}, x: 0, castWith: [] };
        if (inst.ability.if !== undefined && !test(s, ctx, inst.ability.if)) continue;
        (inst.ability.effects as any[]).forEach((e, i) => {
          if (e?.permission) out.push({ p: e.permission as Permission, controller: o.owner, source: src, key: `perm:${o.cardId}:${inst.key}:${i}` });
        });
      }
    }
  for (const e of s.effects)
    for (const part of e.parts) if (part.layer === "rule" && (part.arg as any)?.permission) out.push({ p: (part.arg as any).permission as Permission, controller: e.controller, source: e.source, key: `perm:e${e.id}` });
  return out;
}

const zonesOf = (p: Permission): string[] => {
  const z = p.from ?? p.castFrom;
  return z === undefined ? [] : Array.isArray(z) ? z : [z];
};

/**
 * The permission that lets `seat` cast (`kind` spell) or play as a land (`kind` land) the card `id` now, as
 * the key to note in turnMemory when it is used (its "once each turn" limit). `free`: only permissions to cast
 * it without paying its mana cost. Null when nothing allows it.
 */
export function permissionFor(s: GameState, seat: Seat, id: ObjectId, kind: "spell" | "land", free = false, how?: "payLife"): string | null {
  return findPermission(s, seat, id, kind, free, how)?.key ?? null;
}

/** The permission permissionFor finds, with its key (engine 0.18.0: the cast reads `anyColor` from it). */
export function findPermission(s: GameState, seat: Seat, id: ObjectId, kind: "spell" | "land", free = false, how?: "payLife"): { key: string; p: Permission } | null {
  const o = maybeObj(s, id);
  if (!o) return null;
  for (const f of permissionsInForce(s)) {
    const p = f.p;
    const what = p.what ?? (p.castFrom !== undefined ? "spells" : "cards");
    if (kind === "spell" && what === "lands") continue;
    if (kind === "land" && what === "spells") continue;
    if (free && !p.free) continue;
    // engine 0.35.0 (118.9): "you may cast it without paying its mana cost" allows only that; paying the cost isn't offered
    if (!free && p.free && kind === "spell") continue;
    // 118.9b (engine 0.22.0): a permission that says how to pay ("pay life rather than its mana cost") casts only that way
    if (kind === "spell" && !free && (how === "payLife") !== !!p.payLife) continue;
    if ((p.player ?? f.controller) !== seat) continue;
    if (p.objects) {
      if (!p.objects.includes(id)) continue;
    } else if (p.linked !== undefined) {
      // engine 0.22.0: "you may play cards exiled with [this]" (607.2a): the objects its linked ability noted
      const src = maybeObj(s, f.source);
      if (!src?.linked?.[p.linked]?.includes(id)) continue;
    } else {
      if (!zonesOf(p).includes(o.zone) || (o.owner !== seat && !(p.anyOwner && (o.zone === "graveyard" || o.zone === "exile")))) continue;
    }
    if (o.zone === "library" && topOfLibrary(s, o.owner, 1)[0] !== id) continue; // 401.2: only the top card is seen
    if (!["hand", "graveyard", "exile", "library", "command"].includes(o.zone)) continue;
    if (p.turn === "yours" && s.turn.activeSeat !== seat) continue;
    if (p.afterTurn !== undefined && s.turn.number <= p.afterTurn) continue;
    const types = chars(s, id).types;
    if (kind === "spell" && !castableFaces(o.def).length) continue;
    if (kind === "land" && !playableLandFaces(o.def).length) continue;
    let key = f.key;
    if (p.limit === "oncePerTurn" && s.turnMemory.activated.includes(key)) continue;
    if (p.limit === "eachPermanentType") {
      // Muldrotha: one of each permanent type; a card of several types uses one of its unused types
      const unused = types.filter((t) => PERMANENT_TYPES.includes(t) && !s.turnMemory.activated.includes(`${f.key}:${t}`));
      if (!unused.length) continue;
      key = `${f.key}:${unused[0]}`;
    }
    if (p.select) {
      const ctx: EvalCtx = { controller: seat, self: f.source, vars: {}, x: 0, castWith: [] };
      // "permanent spell" means a permanent card here; the selector reads the card where it is
      const sel = { ...p.select };
      const wantPermanent = sel.kind === "permanent";
      if (wantPermanent) delete sel.kind;
      if (wantPermanent && !types.some((t) => PERMANENT_TYPES.includes(t))) continue;
      if (!matches(s, ctx, { o: id }, sel)) continue;
    }
    return { key, p };
  }
  return null;
}

/** The keys a permission's use notes in turnMemory (its limit), or nothing for a permission without one. */
export function noteUse(s: GameState, key: string | null): GameState {
  if (!key) return s;
  return { ...s, turnMemory: { ...s.turnMemory, activated: [...s.turnMemory.activated, key] } };
}

/**
 * 702.8a, 601.3e: may `seat` cast this card as though it had flash? Static rule changes ("You may cast
 * artifact spells as though they had flash") and "this turn" effects (Borne Upon a Wind).
 */
export function hasFlashPermission(s: GameState, seat: Seat, id: ObjectId): boolean {
  for (const r of rulesInForce(s)) {
    const f = r.rule.flash;
    if (f === undefined || f === false) continue;
    const who = r.effect ? ((r.rule.player as Seat | undefined) ?? r.controller) : r.controller;
    if (who !== seat) continue;
    if (f === true) return true;
    const ctx: EvalCtx = { controller: seat, self: r.source, vars: {}, x: 0, castWith: [] };
    if (matches(s, ctx, { o: id }, f)) return true;
  }
  return false;
}

/** 702.34a (engine 0.18.0): does an effect give this card flashback (with its mana cost as the cost)? */
export function grantedFlashback(s: GameState, id: ObjectId): boolean {
  return rulesInForce(s).some((r) => Array.isArray(r.rule.grantFlashback) && (r.rule.grantFlashback as ObjectId[]).includes(id));
}

/**
 * 702.81a (engine 0.26.0): does this graveyard card have retrace, printed or from a static rule (Six: "During your
 * turn, nonland permanent cards in your graveyard have retrace")?
 */
export function hasRetrace(s: GameState, id: ObjectId): boolean {
  const o = maybeObj(s, id);
  if (!o) return false;
  // a card with printed retrace grants it to itself: a graveyard static ({ zone: "graveyard", effects: [{ ruleEffect:
  // { grantRetrace: { select: { self: true } } } }] }); rule effects otherwise come from the battlefield only
  const own: { rule: JsonObject; controller: Seat; source: ObjectId }[] = [];
  if (o.zone === "graveyard") {
    for (const f of o.def.script?.faces ?? []) {
      for (const a of f.abilities) {
        if (a.kind !== "static" || (a as { zone?: string }).zone !== "graveyard") continue;
        for (const e of ((a as { effects?: JsonObject[] }).effects ?? [])) if (e?.ruleEffect) own.push({ rule: e.ruleEffect as JsonObject, controller: o.owner, source: id });
      }
    }
  }
  for (const r of [...rulesInForce(s), ...own]) {
    const g = r.rule.grantRetrace as { select?: unknown } | undefined;
    if (!g) continue;
    const ctx: EvalCtx = { controller: r.controller, self: r.source, vars: {}, x: 0, castWith: [] };
    if (matches(s, ctx, { o: id }, { zone: "graveyard", owner: "you", ...((g.select ?? {}) as Record<string, unknown>) })) return true;
  }
  return false;
}

/**
 * 702.138a (engine 0.25.0): does a static rule give this graveyard card escape (Underworld Breach: "Each nonland card in
 * your graveyard has escape. The escape cost is equal to the card's mana cost plus exile three other cards from your
 * graveyard")? Returns how many other cards the cost exiles, or null.
 */
export function grantedEscape(s: GameState, id: ObjectId, onStack = false): number | null {
  for (const r of rulesInForce(s)) {
    const g = r.rule.grantEscape as { select?: unknown; exile?: number } | undefined;
    if (!g) continue;
    const ctx: EvalCtx = { controller: r.controller, self: r.source, vars: {}, x: 0, castWith: [] };
    // as the spell is cast it is already on the stack (601.2a): then only what it is counts, not where
    // on the stack it is a spell, not a card in a zone (108.1), so a `kind: "card"` in the selector is left out there
    const sel = { ...((g.select ?? {}) as Record<string, unknown>) };
    if (onStack && sel.kind === "card") delete sel.kind;
    if (matches(s, ctx, { o: id }, { zone: onStack ? "stack" : "graveyard", owner: "you", ...sel })) return g.exile ?? 0;
  }
  return null;
}

/**
 * 609.4b (engine 0.18.0): may `seat` spend mana as though it were mana of any color on this spell or ability?
 * A static rule `spendAnyColor: { players?, spells?, abilities? }` (Chromatic Orrery: {} = everything its
 * controller pays; Mycosynth Lattice: players "each"; a selector names the spells, or the abilities' sources). The cast's own flag covers a
 * permission that says so (`anyColor`, Grenzo), read as the cast began because the card has a new id now.
 */
export function spendsAnyColor(s: GameState, seat: Seat, object: ObjectId, ability: boolean, flagged = false): boolean {
  if (flagged) return true;
  for (const r of rulesInForce(s)) {
    const a = r.rule.spendAnyColor as { players?: string; spells?: any; abilities?: any } | undefined;
    const who = a?.players ?? "you";
    if (!a || !(who === "each" || (who === "you" ? seat === r.controller : seat !== r.controller))) continue;
    const sel = ability ? a.abilities : a.spells;
    if (a.spells === undefined && a.abilities === undefined) return true;
    if (sel === undefined) continue;
    if (sel === true) return true;
    const ctx: EvalCtx = { controller: seat, self: r.source, vars: {}, x: 0, castWith: [] };
    if (matches(s, ctx, { o: object }, sel)) return true;
  }
  return false;
}

/** Cards outside the hand that might be cast or played by permission (the caller checks each). */
export function permittedCandidates(s: GameState, seat: Seat): ObjectId[] {
  const perms = permissionsInForce(s);
  if (!perms.length) return [];
  const out = new Set<ObjectId>();
  for (const f of perms) {
    if (f.p.objects) for (const id of f.p.objects) if (maybeObj(s, id)) out.add(id);
    if (f.p.linked !== undefined) for (const id of maybeObj(s, f.source)?.linked?.[f.p.linked] ?? []) if (maybeObj(s, id)) out.add(id);
    for (const z of zonesOf(f.p)) {
      if (z === "graveyard") for (const p of f.p.anyOwner ? s.seatOrder : [seat]) for (const id of s.zones.graveyard[p] ?? []) out.add(id);
      if (z === "exile") for (const id of s.zones.exile) if (f.p.anyOwner || obj(s, id).owner === seat) out.add(id);
      if (z === "library") for (const id of topOfLibrary(s, seat, 1)) out.add(id);
      if (z === "hand") for (const id of s.zones.hand[seat] ?? []) out.add(id);
    }
  }
  return [...out];
}
