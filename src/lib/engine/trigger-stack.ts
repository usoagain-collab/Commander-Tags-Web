// Putting triggered abilities on the stack (603.3). The next time a player would receive priority, each
// player in APNAP order puts the abilities they control on the stack in any order they choose (603.3b):
// the active player's go on first, so they resolve last. A player with two or more is asked for the
// order. Each ability's modes and targets are chosen as it goes on the stack (603.3c); one that can't
// get the targets it needs is removed (603.3d).

import { apnap } from "./lang/eval";
import { nextCastStep } from "./play";
import { pmapSet } from "./pmap";
import { freshStatus, maybeObj, nextDecisionId } from "./state";
import type { CastInProgress, Choice, Decision, GameEvent, GameObject, GameState, PendingTrigger } from "./types";

/**
 * Puts the next waiting triggered ability on the stack, or asks a player to order theirs. Returns the
 * same state when nothing waits. The caller repeats it (with state-based actions in between, 117.5)
 * until nothing waits and no question is pending.
 */
export function placeNextTrigger(s: GameState, ev: GameEvent[]): GameState {
  if (!s.pendingTriggers.length) return s;
  for (const seat of apnap(s)) {
    const mine = s.pendingTriggers.filter((t) => t.controller === seat);
    if (!mine.length) continue;
    if (mine.length > 1 && mine.some((t) => !t.ordered)) return askOrder(s, seat, mine);
    return place(s, ev, mine[0]);
  }
  // Only triggers of players who have left remain (eliminate drops them; this is a safety net).
  return { ...s, pendingTriggers: [] };
}

function askOrder(s0: GameState, seat: number, mine: PendingTrigger[]): GameState {
  const [s, id] = nextDecisionId(s0);
  const decision: Decision = {
    id,
    seat,
    kind: "orderTriggers",
    prompt: "Put your triggered abilities on the stack in order (the first goes on the stack first, so it resolves last)",
    options: [],
    triggers: mine.map((t) => ({ id: t.id, source: t.source, name: t.name })),
    default: { order: mine.map((t) => t.id) },
    hiddenFromOthers: false,
  };
  return { ...s, pendingDecision: decision };
}

/** The answer to orderTriggers: every one of that player's waiting triggers, each once. */
export function answerOrder(s: GameState, d: Decision, choice: Choice): GameState | string {
  if (!("order" in choice)) return "give the order of your triggered abilities";
  const want = (d.triggers ?? []).map((t) => t.id);
  const order = choice.order;
  if (order.length !== want.length || new Set(order).size !== order.length || !order.every((id) => want.includes(id))) return "list each of your triggered abilities exactly once";
  const mine = order.map((id) => ({ ...s.pendingTriggers.find((t) => t.id === id)!, ordered: true }));
  const others = s.pendingTriggers.filter((t) => !want.includes(t.id));
  return { ...s, pendingTriggers: [...mine, ...others], pendingDecision: null };
}

/** A trigger from a spell on the stack ("when you cast this spell") keeps how that spell was cast (its X). */
function sourceCastOf(s: GameState, t: PendingTrigger): PendingTrigger["trigger"] {
  const src = maybeObj(s, t.source);
  return src && src.zone === "stack" && !src.ability && src.castInfo ? { ...t.trigger, sourceCast: src.castInfo } : t.trigger;
}

/** 603.3: the ability goes on the stack as an object controlled by its controller, then its choices are made. */
function place(s0: GameState, ev: GameEvent[], t: PendingTrigger): GameState {
  const checkpoint: GameState = { ...s0, pendingTriggers: s0.pendingTriggers.filter((x) => x.id !== t.id), pendingDecision: null, priority: { ...s0.priority, passedInRow: [] } };
  const id = checkpoint.nextObjectId;
  const o: GameObject = {
    id,
    cardId: t.sourceCard,
    def: t.def,
    owner: t.controller,
    controller: t.controller,
    zone: "stack",
    status: freshStatus(t.face),
    counters: {},
    damage: 0,
    deathtouchHit: false,
    summoningSick: false,
    attachedTo: null,
    timestamp: checkpoint.nextTimestamp,
    ability: { source: t.source, sourceCard: t.sourceCard, face: t.face, index: t.index, ...(t.part ? { part: t.part } : {}), trigger: sourceCastOf(s0, t) },
  };
  const s: GameState = {
    ...checkpoint,
    nextObjectId: id + 1,
    nextTimestamp: checkpoint.nextTimestamp + 1,
    objects: pmapSet(checkpoint.objects, id, o),
    zones: { ...checkpoint.zones, stack: [...checkpoint.zones.stack, id] },
  };
  const casting: CastInProgress = { kind: "trigger", object: id, seat: t.controller, cost: "", checkpoint, face: t.face, targets: {}, divide: {} };
  return nextCastStep({ ...s, casting }, ev);
}
