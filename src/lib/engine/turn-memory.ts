// What happened this turn (engine 0.14.0): life gained and lost, damage dealt to players, who attacked with
// what, creatures that died, tokens created and permanents that entered. Noted from the events as
// `flushTriggers` reads them (each event once), so a condition or number read after an event sees it.
// `startTurn` resets `turnMemory`, so all of it lasts until the turn ends.

import { chars } from "./chars";
import { pmapGet } from "./pmap";
import { maybeObj } from "./state";
import type { GameEvent, GameState, ObjectId, Seat, TurnMemory } from "./types";

const PERMANENT_TYPES = ["Artifact", "Battle", "Creature", "Enchantment", "Land", "Planeswalker"];
const add = (r: Record<Seat, number> | undefined, seat: Seat, n: number): Record<Seat, number> => ({ ...r, [seat]: (r?.[seat] ?? 0) + n });

/** Notes these (fresh) events in the turn's memory. */
export function noteTurnEvents(s: GameState, fresh: GameEvent[]): GameState {
  let m: TurnMemory = s.turnMemory;
  for (const e of fresh) {
    switch (e.type) {
      case "lifeGain":
        if (e.amount > 0) m = { ...m, lifeGained: add(m.lifeGained, e.seat, e.amount) };
        break;
      case "lifeLoss":
        if (e.amount > 0) m = { ...m, lifeLost: add(m.lifeLost, e.seat, e.amount) };
        break;
      case "damage": {
        if ("p" in e.to && e.amount > 0) m = { ...m, damageTaken: add(m.damageTaken, e.to.p, e.amount) };
        // engine 0.29.0 (120.1): who dealt it, with what colors (the source as it is, or as it last existed)
        const c = e.amount > 0 ? (maybeObj(s, e.source) ? chars(s, e.source) : pmapGet(s.lki, e.source)) : undefined;
        if (c) m = { ...m, damageDealt: [...(m.damageDealt ?? []), { controller: c.controller, colors: [...c.colors], combat: !!e.combat, amount: e.amount }] };
        if (c) m = { ...m, damageLog: [...(m.damageLog ?? []), { source: e.source, controller: c.controller, to: e.to, amount: e.amount, combat: !!e.combat, types: [...c.types], subtypes: [...c.subtypes] }] };
        // engine 0.24.0 (510.2): the players a creature dealt combat damage to this turn
        if ("p" in e.to && e.amount > 0 && e.combat) {
          const to = e.to.p;
          const list = m.combatDamaged?.[e.source] ?? [];
          if (!list.includes(to)) m = { ...m, combatDamaged: { ...m.combatDamaged, [e.source]: [...list, to] } };
        }
        break;
      }
      case "attack": {
        // 508.1: declared as an attacker; its controller attacked this turn
        const o = maybeObj(s, e.object);
        const seat = o ? o.controller : s.turn.activeSeat;
        const list = m.attackers?.[seat] ?? [];
        if (!list.includes(e.object)) m = { ...m, attackers: { ...m.attackers, [seat]: [...list, e.object] } };
        // engine 0.24.0: each declaration with its target (a creature can attack in several combats)
        m = { ...m, attackLog: [...(m.attackLog ?? []), { o: e.object, target: e.target }] };
        break;
      }
      case "zoneChange": {
        if (e.to === "battlefield") {
          m = { ...m, entered: [...(m.entered ?? []), e.newId] };
          const land = landController(s, e.newId);
          if (land !== null) m = { ...m, landsEntered: add(m.landsEntered, land, 1) };
        }
        // 700.11 (engine 0.30.0): a permanent card put into a graveyard from anywhere: its owner descended
        if (e.to === "graveyard" && !m.descended?.includes(e.owner)) {
          const now = maybeObj(s, e.newId);
          if (now && !now.isToken && chars(s, e.newId).types.some((t) => PERMANENT_TYPES.includes(t))) m = { ...m, descended: [...(m.descended ?? []), e.owner] };
        }
        // engine 0.36.0: every move, with what the object was
        {
          const was = e.from === "battlefield" ? pmapGet(s.lki, e.oldId) : undefined;
          const now = maybeObj(s, e.newId);
          const c = was ?? (now ? chars(s, e.newId) : undefined);
          const token = !!(pmapGet(s.lastKnown, e.oldId)?.isToken ?? now?.isToken);
          m = { ...m, moves: [...(m.moves ?? []), { o: e.newId, old: e.oldId, from: e.from, to: e.to, owner: e.owner, controller: was ? was.controller : e.owner, types: [...(c?.types ?? [])], subtypes: [...(c?.subtypes ?? [])], token }] };
        }
        // 700.4: "dies" = put into a graveyard from the battlefield
        if (e.from === "battlefield" && e.to === "graveyard") {
          const c = pmapGet(s.lki, e.oldId);
          const was = pmapGet(s.lastKnown, e.oldId);
          if (c?.types.includes("Creature")) m = { ...m, died: [...(m.died ?? []), { controller: c.controller, owner: e.owner, token: !!was?.isToken }] };
        }
        break;
      }
      // engine 0.26.0: "cards in your hand drawn this turn" (Sylvan Library), "if you discarded it this turn" (mayhem, 702.187b)
      case "draw":
        m = { ...m, drawn: [...(m.drawn ?? []), e.object] };
        break;
      case "discard":
        m = { ...m, discarded: [...(m.discarded ?? []), e.object], discards: add(m.discards, e.seat, 1) };
        break;
      // engine 0.36.0: mills, sacrifices, searches and counters this turn
      case "keywordAction":
        if (e.action === "mill" && e.objects?.length) m = { ...m, milled: [...(m.milled ?? []), ...e.objects] };
        break;
      case "sacrificed": {
        const c = pmapGet(s.lki, e.oldId);
        const token = !!pmapGet(s.lastKnown, e.oldId)?.isToken;
        m = { ...m, sacrificed: [...(m.sacrificed ?? []), { seat: e.seat, types: [...(c?.types ?? [])], subtypes: [...(c?.subtypes ?? [])], token }] };
        break;
      }
      case "searched":
        m = { ...m, searched: [...(m.searched ?? []), { seat: e.seat, library: e.library }] };
        break;
      case "counters":
        if (e.amount > 0) m = { ...m, countersPut: [...(m.countersPut ?? []), { o: e.object, ...(e.object === null && e.seat !== undefined ? { player: e.seat } : {}), kind: e.kind, amount: e.amount, ...(e.by !== undefined ? { by: e.by } : {}) }] };
        break;
      case "tokenCreated": {
        const o = maybeObj(s, e.object);
        if (o) m = { ...m, tokensCreated: add(m.tokensCreated, o.controller, 1), entered: [...(m.entered ?? []), e.object] };
        const land = landController(s, e.object);
        if (land !== null) m = { ...m, landsEntered: add(m.landsEntered, land, 1) };
        break;
      }
    }
  }
  // engine 0.36.0: the events themselves, for "for the first time each turn" (triggers.ts reads the ones before a batch)
  m = { ...m, events: [...(m.events ?? []), ...fresh] };
  return { ...s, turnMemory: m };
}

/** engine 0.24.0: how many times this creature was declared as an attacker this turn (Moraug, dethrone's "first time"). */
export function timesAttacked(s: GameState, id: ObjectId): number {
  return (s.turnMemory.attackLog ?? []).filter((a) => a.o === id).length;
}

/** A land that entered: its controller (as it is now, or as it last was on the battlefield), else null. */
function landController(s: GameState, id: ObjectId): Seat | null {
  const here = maybeObj(s, id);
  const c = here?.zone === "battlefield" ? chars(s, id) : pmapGet(s.lki, id);
  return c?.types.includes("Land") ? c.controller : null;
}

/** 508.1: the creatures this player declared as attackers this turn. */
export function attackersThisTurn(s: GameState, seat: Seat): ObjectId[] {
  return s.turnMemory.attackers?.[seat] ?? [];
}

/** Did this creature attack this turn (it is still the same object)? */
export function attackedThisTurn(s: GameState, id: ObjectId): boolean {
  return Object.values(s.turnMemory.attackers ?? {}).some((l) => l.includes(id));
}
