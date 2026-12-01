// Playtester alpha: plain words for the engine's actions, events and objects, for the table screen.

import { chars } from "@/lib/engine/chars";
import { printedFace } from "@/lib/engine/cards";
import { activatedAbilitiesOf } from "@/lib/engine/lang/abilities";
import { pmapGet } from "@/lib/engine/pmap";
import type { Action, GameState, ObjectId, Ref, Seat } from "@/lib/engine/types";
import type { ViewEvent } from "@/lib/engine/views";

export const STEP_NAMES: Record<string, string> = {
  untap: "Untap",
  upkeep: "Upkeep",
  draw: "Draw",
  main1: "Main 1",
  beginCombat: "Beginning of combat",
  declareAttackers: "Attackers",
  declareBlockers: "Blockers",
  combatDamage: "Combat damage",
  endCombat: "End of combat",
  main2: "Main 2",
  end: "End step",
  cleanup: "Cleanup",
};

/** An object's name from the state as it is now, else as it was (last known information). */
export function nameOf(s: GameState, id: ObjectId, before?: GameState): string {
  for (const st of [s, before]) {
    if (!st) continue;
    const o = pmapGet(st.objects, id);
    if (!o) {
      const last = pmapGet(st.lki, id);
      if (last) return last.name;
    }
    if (o) {
      if (o.ability) return `ability of ${nameOf(st, o.ability.source)}`;
      try {
        return o.zone === "battlefield" || o.zone === "stack" ? chars(st, id).name || printedFace(o).name : printedFace(o).name;
      } catch {
        return printedFace(o).name;
      }
    }
  }
  return `card #${id}`;
}

export function seatName(seat: Seat, names: string[]): string {
  return names[seat] ?? `Seat ${seat + 1}`;
}

export function refName(s: GameState, r: Ref | null | undefined, names: string[]): string {
  if (!r || typeof r !== "object") return "something";
  return "p" in r ? seatName(r.p, names) : nameOf(s, r.o);
}

function costWords(parts: unknown[]): string {
  return parts
    .map((p) => {
      const x = p as Record<string, unknown>;
      if (typeof x.mana === "string") return x.mana;
      if (x.tap) return "{T}";
      if (x.untap) return "{Q}";
      if (x.payLife !== undefined) return `pay ${typeof x.payLife === "number" ? x.payLife : "X"} life`;
      return Object.keys(x)[0] ?? "";
    })
    .filter(Boolean)
    .join(", ");
}

export function abilityLabel(s: GameState, id: ObjectId, index: number): string {
  try {
    const a = activatedAbilitiesOf(chars(s, id).abilities)[index];
    if (!a) return `ability ${index + 1}`;
    const cost = a.kind === "loyalty" ? (a.loyaltyX ? "−X" : `${(a.loyalty ?? 0) > 0 ? "+" : ""}${a.loyalty ?? 0}`) : costWords(a.parts);
    const first = a.from !== "activated" && a.from !== "loyalty" ? a.from : Object.keys(a.effect[0] ?? {})[0] ?? "effect";
    return `${cost || "free"}: ${first}`;
  } catch {
    return `ability ${index + 1}`;
  }
}

export function actionLabel(s: GameState, a: Action): string {
  switch (a.kind) {
    case "pass":
      return "Pass";
    case "playLand": {
      const o = pmapGet(s.objects, a.object);
      const face = a.face && o ? ` (${o.def.faces[a.face]?.name})` : "";
      return `Play ${nameOf(s, a.object)}${face}`;
    }
    case "cast": {
      const o = pmapGet(s.objects, a.object);
      const face = a.face && o ? ` as ${o.def.faces[a.face]?.name}` : "";
      return `Cast ${nameOf(s, a.object)}${face}${a.via ? ` (${a.via})` : ""}`;
    }
    case "activate":
      return `${nameOf(s, a.object)}: ${abilityLabel(s, a.object, a.ability)}`;
    case "activateMana":
      return `Tap ${nameOf(s, a.object)} for ${a.color ?? a.mana?.join("") ?? "mana"}`;
    case "special":
      return `${a.special}${a.object !== undefined ? ` ${nameOf(s, a.object)}` : ""}${a.via ? ` (${a.via})` : ""}`;
    default:
      return a.kind;
  }
}

/** One line of the game log, or null for events not worth a line. */
export function eventLine(e: ViewEvent, s: GameState, before: GameState, names: string[]): string | null {
  const n = (id: unknown) => (typeof id === "number" ? nameOf(s, id, before) : "a card");
  const who = (seat: unknown) => (typeof seat === "number" ? seatName(seat, names) : "Someone");
  switch (e.type) {
    case "turnBegin":
      return `— Turn ${e.turn}: ${who(e.seat)} —`;
    case "landPlayed":
      return `${who(e.seat)} played ${n(e.object)}`;
    case "cast":
      return `${who(e.seat)} cast ${n(e.object)}`;
    case "activate":
      return `${who(e.seat)} activated ${n(e.source)}`;
    case "resolve":
      return `${n(e.object)} resolved`;
    case "countered":
      return `${n(e.object)} was countered`;
    case "fizzle":
      return `${n(e.object)} lost its targets`;
    case "castRolledBack":
      // A bot trying what it can't pay isn't news; yours is.
      return e.seat === 0 ? `You couldn't finish casting (${String(e.reason)})` : null;
    case "attack":
      return `${n(e.object)} attacks ${refName(s, e.target as Ref, names)}`;
    case "block":
      return `${n(e.object)} blocks ${n(e.attacker)}`;
    case "damage":
      return `${n(e.source)} deals ${e.amount} to ${refName(s, e.to as Ref, names)}`;
    case "lifeGain":
      return `${who(e.seat)} gains ${e.amount} life`;
    case "lifeLoss":
      return `${who(e.seat)} loses ${e.amount} life`;
    case "zoneChange":
      if (e.to === "graveyard" && e.from === "battlefield") return `${n(e.newId)} went to the graveyard`;
      if (e.to === "exile") return `${n(e.newId)} was exiled`;
      if (e.to === "hand" && e.from === "battlefield") return `${n(e.newId)} returned to hand`;
      if (e.to === "command") return `${n(e.newId)} went to the command zone`;
      return null;
    case "tokenCreated":
      return `${String(e.name)} token created`;
    case "mulligan":
      return `${who(e.seat)} took a mulligan`;
    case "keep":
      return `${who(e.seat)} kept ${e.cards}`;
    case "lose":
      return `${who(e.seat)} lost (${String(e.reason)})`;
    case "gameOver":
      return e.winner === null ? "Game over: a draw" : `Game over: ${who(e.winner)} won`;
    case "gameDrawn":
      return `Game drawn (${String(e.reason)})`;
    case "commanderDamage":
      return `${who(e.seat)} has taken ${e.total} commander damage from one commander`;
    default:
      return null;
  }
}
