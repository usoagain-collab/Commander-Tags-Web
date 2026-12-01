// Face-down cards (708), engine 0.23.0: morph (702.37), manifest (701.40) and foretell (702.143).
//
// A face-down spell or permanent is a 2/2 creature with no name, text, subtypes or mana cost (708.2a; cards.ts
// `printedFace`); a card face down in exile has no characteristics at all (406.3a). `status.faceDown` says what
// made it face down. Seat views hide its face from everyone but the player allowed to look (708.5, 406.3).
//
// Two special actions live here (116.2): turning a face-down permanent face up (116.2b: for its morph cost,
// 702.37e, or a manifested creature card for its mana cost, 701.40b) and foretelling a card from the hand
// (116.2h: pay {2} during your turn, 702.143a). Casting face down (morph) and casting a foretold card are
// alternative costs in play.ts (`via: "morph"`, `via: "foretell"`).

import { chars } from "./chars";
import { faceKeyword } from "./lang/abilities";
import { tapPlan } from "./lang/run";
import { parseCost, payFromPool, planAutoPay } from "./mana";
import { manaSources } from "./play";
import { moveObject, putCounters } from "./replace";
import { maybeObj, obj, setObj, setSeat } from "./state";
import type { GameEvent, GameState, ObjectId, Seat } from "./types";

/** Auto-pays a mana cost (taps what's needed, then pays from the pool), or null when it can't be paid. */
export function payMana(s0: GameState, ev: GameEvent[], seat: Seat, text: string): GameState | null {
  const cost = parseCost(text);
  if (cost.unsupported.length) return null;
  const plan = planAutoPay(s0.seats[seat].pool, cost, manaSources(s0, seat));
  if (!plan) return null;
  let s = tapPlan(s0, ev, seat, plan);
  const before = s.seats[seat].pool;
  const after = payFromPool(before, cost);
  if (!after) return null;
  s = setSeat(s, seat, { pool: after });
  const spent = Object.fromEntries(Object.entries(before).map(([m, v]) => [m, v - after[m as keyof typeof after]]).filter(([, v]) => v));
  if (Object.keys(spent).length) ev.push({ type: "manaSpent", seat, mana: spent });
  return s;
}

export const canPay = (s: GameState, seat: Seat, text: string) => {
  const cost = parseCost(text);
  return !cost.unsupported.length && !!planAutoPay(s.seats[seat].pool, cost, manaSources(s, seat));
};

// ---------------------------------------------------------------- turning face up (116.2b)

/** The ways this face-down permanent can be turned face up, with what each costs (702.37e, 701.40b-c). */
export function faceUpWays(s: GameState, id: ObjectId): { via: "morph" | "manifest"; cost: string; mega: boolean }[] {
  const o = maybeObj(s, id);
  if (!o || o.zone !== "battlefield" || !o.status.faceDown) return [];
  const out: { via: "morph" | "manifest"; cost: string; mega: boolean }[] = [];
  // 702.37e: a permanent with a morph ability if it were face up (701.40c: a manifested card with morph too)
  const k = faceKeyword(o, 0, "morph") ?? faceKeyword(o, 0, "disguise"); // 702.168d (engine 0.37.0): disguise turns up for its cost
  if (k && typeof k.cost === "string") out.push({ via: "morph", cost: k.cost, mega: k.mega === true });
  // 701.40b: a manifested permanent whose card is a creature card with a mana cost (701.40g: never an instant or sorcery)
  const front = o.def.faces[0];
  if (o.status.faceDown === "manifest" && front.types.includes("Creature") && front.manaCost !== null) out.push({ via: "manifest", cost: front.manaCost.replace(/\{X\}/g, ""), mega: false });
  return out;
}

/** Why `seat` can't turn this permanent face up now, or null (116.2b). */
export function faceUpRefusal(s: GameState, seat: Seat, id: ObjectId | undefined, via?: string): string | null {
  if (id === undefined) return "name the face-down permanent to turn face up";
  const o = maybeObj(s, id);
  if (!o || o.zone !== "battlefield" || !o.status.faceDown) return "that isn't a face-down permanent";
  if (chars(s, id).controller !== seat) return "you can turn face up only a face-down permanent you control (702.37e)";
  const ways = faceUpWays(s, id).filter((w) => via === undefined || w.via === via);
  if (!ways.length) return via ? `it can't be turned face up that way` : "it has no way to be turned face up (no morph cost, and not a manifested creature card)";
  const way = ways[0];
  if (parseCost(way.cost).unsupported.length) return `not yet: costs with ${parseCost(way.cost).unsupported.join(" ")}`;
  if (!canPay(s, seat, way.cost)) return `you can't pay ${way.cost}`;
  return null;
}

/** Pays the cost and turns it face up (708.8). It keeps its id: it didn't change zones, so nothing "enters". */
export function turnFaceUp(s0: GameState, ev: GameEvent[], seat: Seat, id: ObjectId, via?: string): GameState {
  const way = faceUpWays(s0, id).filter((w) => via === undefined || w.via === via)[0];
  const paid = payMana(s0, ev, seat, way.cost);
  if (!paid) return s0;
  const o = obj(paid, id);
  let s = setObj(paid, { ...o, status: { ...o.status, faceDown: null } });
  ev.push({ type: "turnedFaceUp", seat, object: id });
  // 702.37b, 708.11: "As this permanent is turned face up, put a +1/+1 counter on it if its megamorph cost was paid"
  if (way.mega) s = putCounters(s, ev, { o: id }, "+1/+1", 1);
  return s;
}

/** The turn-face-up special actions `seat` could take now, one per way. */
export function faceUpActions(s: GameState, seat: Seat): { object: ObjectId; via: string }[] {
  const out: { object: ObjectId; via: string }[] = [];
  for (const id of s.zones.battlefield) {
    const o = obj(s, id);
    if (!o.status.faceDown) continue;
    for (const w of faceUpWays(s, id)) if (!faceUpRefusal(s, seat, id, w.via)) out.push({ object: id, via: w.via });
  }
  return out;
}

// ---------------------------------------------------------------- foretell (116.2h, 702.143)

export const FORETELL_COST = "{2}";

const hasForetell = (s: GameState, id: ObjectId) => {
  const o = maybeObj(s, id);
  return !!o && o.def.faces.some((_, i) => !!faceKeyword(o, i, "foretell"));
};

/** Why `seat` can't foretell this card now, or null (702.143a: from your hand, any time you have priority during your turn). */
export function foretellRefusal(s: GameState, seat: Seat, id: ObjectId | undefined): string | null {
  if (id === undefined) return "name the card to foretell";
  const o = maybeObj(s, id);
  if (!o || o.zone !== "hand" || o.owner !== seat) return "foretell exiles a card from your hand";
  if (!hasForetell(s, id)) return "that card has no foretell";
  if (s.turn.activeSeat !== seat) return "you can foretell only during your turn (702.143a)";
  if (!canPay(s, seat, FORETELL_COST)) return `you can't pay ${FORETELL_COST}`;
  return null;
}

/** Pays {2} and exiles the card face down, noting the turn (it may be cast for its foretell cost after this turn). */
export function foretellCard(s0: GameState, ev: GameEvent[], seat: Seat, id: ObjectId): GameState {
  const paid = payMana(s0, ev, seat, FORETELL_COST);
  if (!paid) return s0;
  const [s, nid] = moveObject(paid, ev, id, "exile", { faceDown: "foretell" });
  const o = maybeObj(s, nid);
  if (!o || o.zone !== "exile") return s;
  ev.push({ type: "foretold", seat, object: nid });
  return setObj(s, { ...o, foretoldTurn: s.turn.number });
}

/** The foretell special actions `seat` could take now. */
export function foretellActions(s: GameState, seat: Seat): ObjectId[] {
  if (s.turn.activeSeat !== seat) return [];
  return (s.zones.hand[seat] ?? []).filter((id) => hasForetell(s, id) && !foretellRefusal(s, seat, id));
}

/** 702.143a: may this foretold card be cast now (owned by `seat`, foretold in an earlier turn)? */
export const castableForetold = (s: GameState, seat: Seat, id: ObjectId): boolean => {
  const o = maybeObj(s, id);
  return !!o && o.zone === "exile" && o.owner === seat && o.status.faceDown === "foretell" && o.foretoldTurn !== undefined && o.foretoldTurn < s.turn.number;
};
