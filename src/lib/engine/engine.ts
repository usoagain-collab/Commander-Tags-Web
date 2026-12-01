// The engine: `step(state, seat, action) -> { state, events, decision }` (engine-design.md).
// A pure function. It never waits for anyone: it returns the next Decision and stops.
//
// PR 1 built turn steps, priority, playing lands, casting with rollback (601.2, 734), the stack, basic
// state-based actions and elimination. PR 2 adds the card language: spells and abilities with scripts,
// activated and mana abilities, targets (and rechecking them, 608.2b), modes, kicker, X, alternative costs,
// effects that ask questions mid-resolution, extra turns, and the state checks for tokens, deathtouch,
// Auras, Equipment and counters. PR 3 adds combat (combat.ts), Commander rules (casting from the command
// zone with tax, 21 commander damage, 903.9a/b returns, the legend rule, companions: commander.ts), the
// London mulligan (mulligan.ts), and 800.4j: a turn whose player left goes on with no active player.
// PR 4a adds triggered abilities: events are matched against triggers as they happen (triggers.ts), and
// what triggered goes on the stack in APNAP order the next time a player would get priority
// (trigger-stack.ts, 603.3), with state-based actions checked again after (117.5). Cleanup gives priority
// when something triggers during it (514.3a).

import { startEngines } from "./speed";
import { phaseInFor } from "./phasing";
import { sagaChapters, sagasToSacrifice } from "./saga";
import { chars, hasKeyword, rulesInForce } from "./chars";
import { cantLose, landsPerTurn, maxHandSize, noMaxHandSize, restricted, untapsForOthers } from "./restrictions";
import { controlEffects, dropDeadEffects, endCombatEffects, endStepEffects, endTurnEffects, nextTurnEffects, spendRuleEffect, untapStepEffects } from "./effects";
import { isBestowed, needsLayers as needsLayersCheck } from "./layers";
import { answerAssignment, answerAttackers, answerBlockers, beginCombatDamage, beginDeclareAttackers, beginDeclareBlockers, resumeCombat, secondDamageStep } from "./combat";
import { answerSbaChoice, companionRefusal, SBA_CHOICES, sbaChoice, takeCompanion } from "./commander";
import { answerMulligan, resumeMulligans } from "./mulligan";
import { castableFaces, isPermanentFace, playableLandFaces, printedFace } from "./cards";
import { pmapEmpty } from "./pmap";
import { drawGame, eliminate } from "./players";
import {
  activateActions,
  activateManaAbility,
  activateRefusal,
  askPayment,
  beginActivation,
  beginCast,
  castActions,
  castRefusal,
  castWords,
  isCastDecision,
  answerCast,
  manaActions,
  manaSources,
  recheckTargets,
  selfOf,
  stackActivatable,
  stackTrigger,
  modesOf,
  triggerSourceCast,
  xOf,
  planFor,
  targetSpecsFor,
} from "./play";
import { completeDungeon, finishedDungeons } from "./dungeons";
import { answerResolution, enterAttacking, leaveStack, newResolution, protectedFrom, runResolution, setCastProvider, setManaSourceProvider, setTargetProvider } from "./lang/run";
import { matches, numberOf, test } from "./lang/eval";
import { faceKeyword } from "./lang/abilities";
import { flushTriggers, stateTriggers } from "./triggers";
import { answerOrder, placeNextTrigger } from "./trigger-stack";
import { RULES } from "./rules-refs";
import { specialRefusal } from "./special";
import { beginTurnControl, routeDecision } from "./player-control";
import { suspendActions, suspendCard, suspendRefusal } from "./suspend";
import { noteUse, permissionFor, permittedCandidates } from "./permissions";
import { preparedCopyKept } from "./prepare";
import { unlockActions, unlockDoor, unlockRefusal } from "./room";
import { faceUpActions, faceUpRefusal, foretellActions, foretellCard, foretellRefusal, turnFaceUp } from "./face-down";
import { plotActions, plotCard, plotRefusal } from "./plot";
import { applyManual, beginManualResolve, manualRefusal, resolvesByHand } from "./manual";
import { noteKnowledge } from "./views";
import { BadAnswer, chooseProtector, protectorChoices, destroyObject, discardObject, drawCard, putCounters, sacrificeObject, dryRun, endTurnShields, moveObject, NeedChoice, nextTurnShields, withAnswers, simultaneously } from "./replace";
import { ceaseToExist, emptyPools, living, maybeObj, nextDecisionId, nextLiving, obj, pairedOf, setObj, setSeat, setTapped } from "./state";
import type { Json, JsonObject } from "./lang/script-types";
import type { Action, Characteristics, Choice, Decision, GameEvent, GameObject, GameState, MoveOptions, ObjectId, Seat, Step, StepResult } from "./types";

export { manaSources } from "./play";

setManaSourceProvider((s, seat, convoke) => manaSources(s, seat, convoke));
// 702.85a: cascade casts a card without paying its mana cost while its trigger resolves (X is 0, 107.3).
setTargetProvider(targetSpecsFor);
// engine 0.32.0 (712.8a): "cast it transformed": a transforming double-faced card is cast with its back face up.
setCastProvider((s, ev, seat, id, opts = {}) =>
  beginCast(s, ev, seat, id, opts.transformed && obj(s, id).def.layout === "transform" ? 1 : castableFaces(obj(s, id).def)[0] ?? 0, opts.free ? "free" : opts.via, { ...(opts.free ? { x: 0 } : {}), ...(opts.checkpoint ? { checkpoint: opts.checkpoint } : {}), ...(opts.gainsHaste ? { gainsHaste: true } : {}), ...(opts.exileAfter ? { exileAfter: true } : {}) }),
);

export const STEP_ORDER: Step[] = [
  "untap",
  "upkeep",
  "draw",
  "main1",
  "beginCombat",
  "declareAttackers",
  "declareBlockers",
  "combatDamage",
  "endCombat",
  "main2",
  "end",
  "cleanup",
];

export function phaseOf(step: Step) {
  if (step === "untap" || step === "upkeep" || step === "draw") return "beginning" as const;
  if (step === "main1") return "precombatMain" as const;
  if (step === "main2") return "postcombatMain" as const;
  if (step === "end" || step === "cleanup") return "ending" as const;
  return "combat" as const;
}

const isMain = (step: Step) => step === "main1" || step === "main2";

// ---------------------------------------------------------------- public entry point

export function step(state: GameState, seat0: Seat, action: Action): StepResult {
  // 724.5 (engine 0.31.0): a controlled player's decisions are made by the player controlling them, and played as
  // the controlled player; the controlled player may still concede (724.6) and set their own preferences.
  let seat = seat0;
  const pd = state.pendingDecision;
  if (pd?.by !== undefined && action.kind !== "concede" && action.kind !== "setPreference") {
    if (seat0 === pd.by) seat = pd.seat;
    else if (seat0 === pd.seat) return { state, events: [], decision: pd, error: `seat ${pd.seat} is controlled by seat ${pd.by} right now (724.5)` };
  }
  const r = stepRouted(state, seat, action);
  if (r.error) return r;
  const routed = routeDecision(r.state);
  return routed === r.state ? r : { ...r, state: routed, decision: routed.pendingDecision };
}

function stepRouted(state: GameState, seat: Seat, action: Action): StepResult {
  const rc = state.replacementChoice;
  if (rc) {
    // A replacement effect asked mid-action (616.1, 903.9b). Conceding drops the action; an answer replays it.
    if (action.kind === "concede") return run(rc.base, seat, action, [], state);
    if (action.kind === "setPreference") return { state, events: [], decision: state.pendingDecision, error: "answer the pending choice first (it can say always)" };
    const d = state.pendingDecision!;
    if (seat !== d.seat) return { state, events: [], decision: d, error: `waiting for seat ${d.seat}` };
    if (action.kind !== "answer" || action.decision !== d.id) return { state, events: [], decision: d, error: "answer the pending choice first" };
    return run(rc.base, rc.seat, rc.action, [...rc.answers, action.choice], state);
  }
  return run(state, seat, action, [], state);
}

/**
 * Plays an action with these answers for the replacement questions it reaches. A question with no answer
 * yet comes back as the pending decision, with the state as it was before the action (nothing happened yet).
 */
function run(base: GameState, seat: Seat, action: Action, answers: Choice[], shown: GameState): StepResult {
  try {
    const r = withAnswers(answers, () => stepNow(base, seat, action));
    // What each seat now knows (views.ts): revealed and looked-at cards, and a shuffle forgetting them.
    if (r.error) return r;
    const state = noteKnowledge(r.state, r.events);
    return state === r.state ? r : { ...r, state };
  } catch (e) {
    if (e instanceof BadAnswer) return { state: shown, events: [], decision: shown.pendingDecision, error: e.message };
    if (!(e instanceof NeedChoice)) throw e;
    const id = base.nextDecisionId;
    const b: GameState = { ...base, nextDecisionId: id + 1 };
    const decision: Decision = { ...e.decision, id };
    return { state: { ...b, pendingDecision: decision, replacementChoice: { base: b, seat, action, answers } }, events: [], decision };
  }
}

function stepNow(state: GameState, seat: Seat, action: Action): StepResult {
  const refuse = (error: string): StepResult => ({ state, events: [], decision: state.pendingDecision, error });
  if (state.over) return refuse("the game is over");
  if (!state.seats[seat]) return refuse(`no seat ${seat}`);
  if (state.seats[seat].lost) return refuse(`seat ${seat} has left the game`);
  const ev: GameEvent[] = [];
  const done = (s0: GameState): StepResult => {
    // Every event is matched against triggers before the step ends; settle already did this for nearly all.
    const s = s0.over ? s0 : flushTriggers(s0, ev);
    return { state: s, events: ev, decision: s.pendingDecision };
  };

  if (action.kind === "concede") return done(afterLoss(eliminate(state, ev, seat, "conceded"), ev));
  if (action.kind === "setPreference") {
    if (typeof action.commanderAlways !== "boolean") return refuse("commanderAlways is true or false");
    ev.push({ type: "preferenceSet", seat, commanderAlways: action.commanderAlways });
    return { state: { ...state, seats: { ...state.seats, [seat]: { ...state.seats[seat], commanderAlways: action.commanderAlways } } }, events: ev, decision: state.pendingDecision };
  }
  if (action.kind === "rewind") return refuse("undo goes through the game session (session.ts), which keeps the history");
  if (action.kind === "manual") {
    if (!action.edit || typeof action.edit !== "object") return refuse("say what to change");
    const why = manualRefusal(state, seat, action.edit);
    if (why) return refuse(why);
    const s = applyManual(state, ev, seat, action.edit, !action.suppressTriggers);
    // At priority: state-based actions and triggers, then the seat has priority again (and nothing is a
    // loop of mandatory actions any more, 104.4b). While resolving or paying: they wait (608.2, 117.5).
    if (state.pendingDecision!.kind === "priority") return done(givePriority({ ...s, loopGuard: { seen: [] } }, ev, seat));
    return done(s);
  }

  const d = state.pendingDecision;
  if (!d) return refuse("nothing to decide");
  if (d.seat !== seat) return refuse(`waiting for seat ${d.seat}`);

  if (state.manaPaying) {
    // 605.3a: the permanents a mana ability's cost sacrifices, then the question it interrupted comes back.
    const mp = state.manaPaying;
    if (action.kind !== "answer" || action.decision !== d.id) return refuse("choose what to sacrifice first (or cancel)");
    const back = { ...state, pendingDecision: mp.resume, manaPaying: null };
    if ("cancel" in action.choice) return { state: back, events: [], decision: back.pendingDecision };
    // engine 0.28.0 (605.4a): the color for a triggered mana ability it set off ("adds an additional one mana of any color")
    if (mp.triggerColor && !("color" in action.choice)) return refuse("choose a color");
    if (!mp.triggerColor && !("objects" in action.choice)) return refuse("choose what to sacrifice");
    const more = mp.triggerColor && "color" in action.choice ? { mana: mp.mana, sacrifice: mp.sacrifice, triggerColor: action.choice.color } : { mana: mp.mana, sacrifice: "objects" in action.choice ? action.choice.objects : undefined };
    const r = activateManaAbility(back, ev, seat, mp.object, mp.ability, mp.color, more);
    if (typeof r === "string") return refuse(r);
    if (r.manaPaying) return done(r);
    if (mp.resume?.kind === "payCost") return done(askPayment({ ...r, pendingDecision: null }));
    if (!mp.resume || mp.resume.kind === "priority") return done(givePriority(r, ev, seat));
    return done(r);
  }

  if (d.kind === "priority") return priorityAction(state, ev, seat, action, refuse, done);

  if (isCastDecision(state)) {
    if (action.kind === "activateMana" && d.kind === "payCost") {
      const r = activateManaAbility(state, ev, seat, action.object, action.ability, action.color, { mana: action.mana, sacrifice: action.sacrifice });
      if (typeof r === "string") return refuse(r);
      if (r.manaPaying) return done(r);
      return done(askPayment({ ...r, pendingDecision: null }));
    }
    if (action.kind !== "answer" || action.decision !== d.id) return refuse(d.kind === "payCost" ? "answer the payment first (pay, or cancel the spell)" : "answer the pending choice first (or cancel)");
    const kind = state.casting!.kind;
    const r = answerCast(state, ev, action.choice);
    if (typeof r === "string") return refuse(r);
    return done(afterCasting(r, ev, seat, kind));
  }

  if (action.kind !== "answer" || action.decision !== d.id) return refuse("answer the pending choice first");

  if (d.kind === "manualResolve") {
    if (!("done" in action.choice) || action.choice.done !== true) return refuse("press Done once the card's changes are made");
    return done(finishManualResolve(state, ev));
  }

  if (state.resolving?.waiting) {
    const r = answerResolution(state, ev, action.choice);
    if (typeof r === "string") return refuse(r);
    return done(afterResolving(r, ev));
  }

  if (d.kind === "chooseObjects" && d.purpose === "discard") return answerDiscard(state, ev, d, action.choice, refuse, done);
  const answered = answerTurnAction(state, ev, d, action.choice);
  if (answered === null) return refuse(`not yet: ${d.kind} decisions`);
  if (typeof answered === "string") return refuse(answered);
  return done(answered);
}

/** The active player gets priority once a turn-based action is done (507.2, 508.2, 509.2, 510.3). */
const priorityToActive = (ev: GameEvent[]) => (s: GameState) => givePriority(s, ev, s.turn.activeSeat);

/** Starts the first turn once every opening hand is kept (103.5, 103.8). */
export const firstTurn = (ev: GameEvent[]) => (s: GameState) => {
  const first = s.gameMemory.firstSeat;
  return startTurn(s, ev, s.seats[first].lost ? nextLiving(s, first) : first); // 800.4k
};

/** Answers to mulligans, combat declarations and state-based action choices. Null: not one of those. */
function answerTurnAction(s: GameState, ev: GameEvent[], d: Decision, choice: Choice): GameState | string | null {
  if (s.mulligan && (d.kind === "mulligan" || d.kind === "bottomCards" || d.purpose === "openingHand" || d.purpose === "openingHandExile")) return answerMulligan(s, ev, d, choice, firstTurn(ev));
  if (d.kind === "declareAttackers") return answerAttackers(s, ev, d, choice, priorityToActive(ev));
  if (d.kind === "declareBlockers") return answerBlockers(s, ev, d, choice, priorityToActive(ev));
  if (d.kind === "assignCombatDamage") return answerAssignment(s, ev, d, choice, priorityToActive(ev));
  if (d.kind === "orderTriggers") {
    const r = answerOrder(s, d, choice);
    return typeof r === "string" ? r : settle(r, ev);
  }
  if (SBA_CHOICES.has(d.kind)) {
    const r = answerSbaChoice(s, ev, d, choice);
    return typeof r === "string" ? r : settle(r, ev); // check state-based actions again (704.3)
  }
  return null;
}

/**
 * A cast or activation that just finished (or rolled back) hands priority back (601.2i, 117.3c). A spell
 * cast in the middle of a resolution (cascade) lets that resolution go on. A triggered ability that went on
 * the stack lets the rest wait their turn, then the player who was about to get priority gets it (117.5).
 */
function afterCasting(s: GameState, ev: GameEvent[], seat: Seat, kind: "spell" | "ability" | "trigger" = "spell"): GameState {
  if (s.casting || s.pendingDecision || s.over) return s;
  if (s.resolving && !s.resolving.waiting) return afterResolving(runResolution(s, ev), ev);
  if (kind === "trigger") return settle(s, ev);
  return givePriority(s, ev, seat);
}

/** A manual card's changes are made: it leaves the stack (to its owner's graveyard, unless it moved itself) and play goes on. */
function finishManualResolve(s0: GameState, ev: GameEvent[]): GameState {
  const id = s0.manualResolving?.object;
  let s: GameState = { ...s0, manualResolving: null, pendingDecision: null };
  if (id !== undefined && maybeObj(s, id)?.zone === "stack") s = leaveStack(s, ev, id, "graveyard");
  return afterResolving(s, ev);
}

/** A resolution that finished: the active player gets priority (117.3b). */
function afterResolving(s: GameState, ev: GameEvent[]): GameState {
  if (s.pendingDecision || s.over) return s;
  return givePriority(s, ev, s.turn.activeSeat);
}

// ---------------------------------------------------------------- priority

function priorityAction(
  s: GameState,
  ev: GameEvent[],
  seat: Seat,
  action: Action,
  refuse: (e: string) => StepResult,
  settled: (s: GameState) => StepResult,
): StepResult {
  // 104.4b: a loop is mandatory only while no one does anything but pass; anything else breaks it.
  // A cast that rolls back in the same step (601.2c, no legal target) leaves the game exactly as it was.
  const before = s;
  const done = (next: GameState): StepResult => {
    if (next === before) return { state: before, events: ev, decision: before.pendingDecision };
    if (action.kind === "pass" || !next.loopGuard.seen.length) return settled(next);
    return settled({ ...next, loopGuard: { seen: [] } });
  };
  switch (action.kind) {
    case "pass":
      return done(pass(s, ev, seat));
    case "playLand": {
      const why = landRefusal(s, seat, action.object, action.face);
      if (why) return refuse(why);
      return done(playLand(s, ev, seat, action.object, resolveFace(s, action.object, action.face, "land")));
    }
    case "cast": {
      const why = castRefusal(s, seat, action.object, action.face, action.via);
      if (why) return refuse(why);
      return done(afterCasting(beginCast(s, ev, seat, action.object, action.via === "disturb" ? 1 : resolveFace(s, action.object, action.face, "cast"), action.via), ev, seat));
    }
    case "activateMana": {
      const r = activateManaAbility(s, ev, seat, action.object, action.ability, action.color, { mana: action.mana, sacrifice: action.sacrifice });
      if (typeof r === "string") return refuse(r);
      if (r.manaPaying) return done(r);
      return done(givePriority(r, ev, seat)); // mana abilities don't use the stack; the player keeps priority
    }
    case "activate": {
      const why = activateRefusal(s, seat, action.object, action.ability);
      if (why) return refuse(why);
      return done(afterCasting(beginActivation(s, ev, seat, action.object, action.ability), ev, seat));
    }
    case "special": {
      if (action.special === "suspend") {
        // 116.2f, 702.62a (engine 0.18.0)
        const why = suspendRefusal(s, seat, action.object);
        if (why) return refuse(why);
        return done(givePriority(suspendCard(s, ev, seat, action.object!), ev, seat)); // 116.3c
      }
      if (action.special === "turnFaceUp") {
        // 116.2b, 702.37e, 701.40b (engine 0.23.0): turning a face-down permanent face up doesn't use the stack
        const why = faceUpRefusal(s, seat, action.object, action.via);
        if (why) return refuse(why);
        return done(givePriority(turnFaceUp(s, ev, seat, action.object!, action.via), ev, seat));
      }
      if (action.special === "foretell") {
        // 116.2h, 702.143a (engine 0.23.0)
        const why = foretellRefusal(s, seat, action.object);
        if (why) return refuse(why);
        return done(givePriority(foretellCard(s, ev, seat, action.object!), ev, seat));
      }
      if (action.special === "plot") {
        // 116.2k, 702.170a (engine 0.33.0)
        const why = plotRefusal(s, seat, action.object);
        if (why) return refuse(why);
        return done(givePriority(plotCard(s, ev, seat, action.object!), ev, seat));
      }
      if (action.special === "unlockRoom") {
        // 116.2m, 709.5e (engine 0.31.0)
        const why = unlockRefusal(s, seat, action.object, action.door);
        if (why) return refuse(why);
        return done(givePriority(unlockDoor(s, ev, seat, action.object!, action.door!), ev, seat));
      }
      if (action.special !== "companion") return refuse(specialRefusal(action.special));
      const why = companionRefusal(s, seat);
      if (why) return refuse(why);
      return done(givePriority(takeCompanion(s, ev, seat), ev, seat)); // 116.3c: the player keeps priority
    }
    case "answer":
      return refuse("there's no question to answer; you have priority");
    default:
      return refuse("not a legal action now");
  }
}

/** Every legal starting action for the seat with priority (engine-design.md section 3). */
export function legalStartingActions(s: GameState, seat: Seat): Action[] {
  const out: Action[] = [{ kind: "pass" }];
  const exiledLands = s.zones.exile.filter((id) => obj(s, id).onAdventure && obj(s, id).owner === seat);
  for (const id of new Set([...s.zones.hand[seat], ...exiledLands, ...permittedCandidates(s, seat)])) {
    const o = obj(s, id);
    for (const face of playableLandFaces(o.def)) if (!landRefusal(s, seat, id, face)) out.push({ kind: "playLand", object: id, face });
  }
  out.push(...castActions(s, seat), ...activateActions(s, seat), ...manaActions(s, seat));
  if (!companionRefusal(s, seat)) out.push({ kind: "special", special: "companion" });
  for (const object of suspendActions(s, seat)) out.push({ kind: "special", special: "suspend", object });
  for (const a of faceUpActions(s, seat)) out.push({ kind: "special", special: "turnFaceUp", object: a.object, via: a.via });
  for (const object of foretellActions(s, seat)) out.push({ kind: "special", special: "foretell", object });
  for (const object of plotActions(s, seat)) out.push({ kind: "special", special: "plot", object });
  for (const a of unlockActions(s, seat)) out.push({ kind: "special", special: "unlockRoom", object: a.object, door: a.door });
  return out;
}

function givePriority(s0: GameState, ev: GameEvent[], seat: Seat, resetPasses = true): GameState {
  const s: GameState = { ...s0, priority: { seat, passedInRow: resetPasses ? [] : s0.priority.passedInRow } };
  return settle(s, ev);
}

/**
 * A player is about to get priority (117.5): run state-based actions (704.3), then put waiting triggered
 * abilities on the stack (603.3), and repeat until neither happens. Then ask the priority holder.
 * 903.9a is a state-based action, so a commander's "dies" abilities trigger before its owner is asked
 * whether it goes to the command zone, and go on the stack after.
 */
/**
 * 610.3a (engine 0.18.0): once the source of an "exile ... until [it] leaves the battlefield" effect has left,
 * the exiled cards return to the battlefield under their owners' control. A card that left exile in the
 * meantime is a new object and stays where it is (610.3b).
 */
function returnExiled(s0: GameState, ev: GameEvent[]): GameState {
  const list = s0.exiledUntil ?? [];
  const gone = list.filter((r) => maybeObj(s0, r.source)?.zone !== "battlefield");
  if (!gone.length) return s0;
  let s: GameState = { ...s0, exiledUntil: list.filter((r) => !gone.includes(r)) };
  for (const r of gone)
    for (const id of r.objects) {
      const o = maybeObj(s, id);
      if (o?.zone === "exile") [s] = moveObject(s, ev, id, "battlefield", { controller: o.owner });
    }
  return s;
}

function settle(s0: GameState, ev: GameEvent[]): GameState {
  let s = s0;
  for (let round = 0; ; round++) {
    if (round > 1000) return drawGame(s, ev, `state-based actions and triggers didn't settle (${RULES.loopGuard})`);
    s = stateTriggers(stateBasedActions(noticeControl(flushTriggers(s, ev), ev), ev));
    s = controlEffects(s, ev, (id) => (maybeObj(s, id)?.zone === "battlefield" ? chars(s, id).controller : null)); // 611.2b (engine 0.34.0)
    if (s.over) return s;
    const back = returnExiled(s, ev);
    if (back !== s) {
      s = back;
      continue;
    }
    // State-based actions with a choice (legend rule, commander to the command zone) ask before priority.
    const c = sbaChoice(s, ev);
    if (c) {
      if (c.pendingDecision) return c;
      s = c;
      continue;
    }
    if (!s.pendingTriggers.length) break;
    s = placeNextTrigger({ ...s, pendingDecision: null }, ev);
    if (s.pendingDecision || s.casting || s.over) return s;
  }
  const active = s.turn.activeSeat;
  // 800.4j: if the active player left, the turn goes on without them; whoever would be next gets priority.
  let seat = s.priority.seat ?? active;
  if (s.seats[seat].lost) {
    seat = nextLiving(s, seat);
    s = { ...s, priority: { ...s.priority, seat } };
  }
  const [s1, id] = nextDecisionId(s);
  ev.push({ type: "priority", seat });
  const decision: Decision = {
    id,
    seat,
    kind: "priority",
    prompt: "You have priority",
    options: legalStartingActions(s1, seat),
    default: undefined,
    hiddenFromOthers: true,
  };
  return { ...s1, pendingDecision: decision };
}

function pass(s: GameState, ev: GameEvent[], seat: Seat): GameState {
  const passed = [...s.priority.passedInRow, seat];
  const everyone = living(s).every((x) => passed.includes(x));
  if (!everyone) return givePriorityKeepPasses({ ...s, priority: { seat, passedInRow: passed } }, ev, nextLiving(s, seat));
  // 117.4: all players passed in succession.
  if (s.zones.stack.length === 0) return advanceStep({ ...s, pendingDecision: null }, ev);
  const looped = mandatoryLoop(s);
  if (looped.over) return drawGame(s, ev, `a loop of mandatory actions (${RULES.loopGuard})`);
  const resolved = resolveTop({ ...looped, pendingDecision: null }, ev);
  return afterResolving(resolved, ev); // 117.3b
}

/**
 * 104.4b: the game as it stands before a resolution, without object ids (each loop makes new objects).
 * The same position a third time with nothing but passes in between is a loop of mandatory actions.
 */
function mandatoryLoop(s: GameState): GameState {
  const name = (id: ObjectId) => {
    const o = obj(s, id);
    return `${o.def.oracleId}:${o.ability ? `a${o.ability.index ?? ""}` : ""}`;
  };
  const field = s.zones.battlefield.map((id) => {
    const o = obj(s, id);
    return `${name(id)}|${chars(s, id).controller}|${o.status.tapped ? 1 : 0}|${JSON.stringify(o.counters)}|${o.damage}`;
  });
  const key = JSON.stringify([
    s.turn.number,
    s.turn.step,
    s.zones.stack.map(name),
    field.sort(),
    s.seatOrder.map((x) => [s.seats[x].life, s.zones.hand[x].length, s.zones.library[x].length, s.zones.graveyard[x].length, s.seats[x].poison]),
    s.zones.exile.length,
  ]);
  const seen = [...s.loopGuard.seen, key].slice(-200);
  if (seen.filter((k) => k === key).length >= 3) return { ...s, over: true };
  return { ...s, loopGuard: { seen } };
}

function givePriorityKeepPasses(s: GameState, ev: GameEvent[], seat: Seat): GameState {
  return settle({ ...s, priority: { seat, passedInRow: s.priority.passedInRow } }, ev);
}

// ---------------------------------------------------------------- turns and steps

/**
 * A permanent whose controller changed is new to that player (302.6: it can't attack or {T} until it has been
 * theirs since their turn began), and it leaves combat (506.4).
 */
function noticeControl(s0: GameState, ev: GameEvent[]): GameState {
  if (!needsLayersCheck(s0) && !s0.zones.battlefield.some((id) => obj(s0, id).seenController !== undefined)) return s0;
  let s = s0;
  for (const id of s0.zones.battlefield) {
    const o = obj(s, id);
    const now = chars(s, id).controller;
    const before = o.seenController ?? o.controller;
    if (now === before) continue;
    s = setObj(s, { ...o, seenController: now, summoningSick: true, controlSince: s.nextTimestamp });
    s = { ...s, nextTimestamp: s.nextTimestamp + 1 };
    ev.push({ type: "controlChanged", object: id, from: before, to: now });
    if (s.combat) s = { ...s, combat: { ...s.combat, attackers: s.combat.attackers.filter((x) => x.id !== id), blockers: s.combat.blockers.filter((x) => x.id !== id) } };
  }
  return s;
}

/** engine 0.36.0: last turn's memory as it is kept (no events, no nested last turn). */
function lastTurnOf(m: GameState["turnMemory"]): GameState["turnMemory"] {
  const { events: _e, lastTurn: _l, ...rest } = m;
  void _e;
  void _l;
  return rest;
}

export function startTurn(s1: GameState, ev: GameEvent[], seat: Seat, extraTag?: number): GameState {
  // "Until your next turn" ends as that turn begins; for players who left, as their turn would have begun (800.4m).
  let s2 = flushTriggers(s1, ev);
  const order = s2.seatOrder;
  const from = order.indexOf(s2.turn.activeSeat);
  for (let i = 1; i <= order.length && s2.turn.number > 0; i++) {
    const x = order[(from + i) % order.length];
    if (x === seat) break;
    if (s2.seats[x].lost) s2 = nextTurnShields(nextTurnEffects(s2, ev, x), x);
  }
  const s0 = nextTurnShields(nextTurnEffects(s2, ev, seat), seat); // before last turn's look-back information goes
  const number = s0.turn.number + 1;
  const s: GameState = {
    ...s0,
    turn: { number, activeSeat: seat, step: "untap", attackersDeclared: false, ...(extraTag !== undefined ? { extraTag } : {}) },
    priority: { seat: null, passedInRow: [] },
    pendingDecision: null,
    // engine 0.36.0: last turn's memory stays one turn (without its events or its own last turn)
    turnMemory: { landsPlayed: {}, spellsCast: {}, loyaltyUsed: [], activated: [], ...(s0.turn.number > 0 ? { lastTurn: lastTurnOf(s0.turnMemory) } : {}) },
    lki: pmapEmpty(), // LKI is kept for the turn only (PR 1)
    loopGuard: { seen: [] },
    lastKnown: pmapEmpty(),
    lastKnownSpells: undefined,
    gameMemory: {
      ...s0.gameMemory,
      turnsTaken: { ...s0.gameMemory.turnsTaken, [seat]: (s0.gameMemory.turnsTaken[seat] ?? 0) + 1 },
    },
  };
  ev.push({ type: "turnBegin", turn: number, seat });
  // 724.1 (engine 0.31.0): control from the last turn ends; control of this turn's player begins
  return beginStep(beginTurnControl(s, ev, seat), ev);
}

function beginStep(s0: GameState, ev: GameEvent[]): GameState {
  let s = s0;
  const { step: current, activeSeat } = s.turn;
  // 614.10: "skip your next [step]" and "skip your [step]" (rule changes, 613.11).
  const skip = current === "cleanup" ? undefined : rulesInForce(s).find((r) => r.rule.skipStep === current && (r.effect ? r.rule.player === activeSeat : r.controller === activeSeat));
  if (skip) {
    if (skip.effect) s = spendRuleEffect(s, skip.effect.id);
    ev.push({ type: "stepSkipped", step: current, seat: activeSeat });
    return advanceStep(s, ev);
  }
  ev.push({ type: "stepBegin", step: current });
  // 702.30a (engine 0.21.0): remember when this player's upkeeps begin (echo)
  if (current === "upkeep") {
    const marks = s.seats[activeSeat].upkeepMarks;
    s = { ...setSeat(s, activeSeat, { upkeepMarks: [marks ? marks[1] : -1, s.nextTimestamp] }), nextTimestamp: s.nextTimestamp + 1 };
  }
  if (current === "end") s = endStepEffects(s, ev, activeSeat);
  // 800.4j: a turn whose player has left goes on, but there's no one to take its turn-based actions.
  const gone = s.seats[activeSeat].lost;
  switch (current) {
    case "untap": {
      if (gone) return advanceStep(s, ev);
      // 502.1, 702.26a: first, what phased out under the active player phases in.
      s = phaseInFor(s, ev, activeSeat);
      // 502.2-502.3: the active player's permanents lose summoning sickness and untap. No priority (502.4).
      // 502.3: effects can keep some from untapping ("doesn't untap during your untap step"); which ones is
      // decided first, then they all untap at once.
      const stay = new Set(s.zones.battlefield.filter((id) => restricted(s, "doesntUntap", id)));
      for (const id of s.zones.battlefield) {
        const o = obj(s, id);
        if (chars(s, id).controller !== activeSeat) continue; // after layer 2 (a stolen creature untaps for its new controller)
        if (o.summoningSick) s = setObj(s, { ...o, summoningSick: false });
        if (!stay.has(id)) s = setTapped(s, ev, id, false);
      }
      // 502.3 (engine 0.14.0): "untap all permanents you control during each other player's untap step" (Seedborn
      // Muse): a rule effect `untapDuringOthers: <objects>` of a player whose untap step this isn't.
      for (const id of untapsForOthers(s, activeSeat)) if (obj(s, id).status.tapped && !stay.has(id)) s = setTapped(s, ev, id, false);
      // engine 0.17.0: "doesn't untap during its controller's next untap step" has now done its work
      const sNow = s;
      s = untapStepEffects(s, ev, activeSeat, (id) => (maybeObj(sNow, id)?.zone === "battlefield" ? chars(sNow, id).controller : null));
      return advanceStep(s, ev);
    }
    case "draw":
      if (!gone) s = drawCard(s, ev, activeSeat);
      return givePriority(s, ev, activeSeat);
    case "main1":
      // 715.3c: as the precombat main phase begins, the active player puts a lore counter on each Saga they control.
      if (!gone) for (const id of s.zones.battlefield) if (chars(s, id).controller === activeSeat && sagaChapters(s, id).length) s = putCounters(s, ev, { o: id }, "lore", 1);
      return givePriority(s, ev, activeSeat);
    case "declareAttackers":
      return beginDeclareAttackers(s, ev, priorityToActive(ev));
    case "declareBlockers":
      return beginDeclareBlockers(s, ev, priorityToActive(ev));
    case "combatDamage":
      return beginCombatDamage(s, ev, priorityToActive(ev));
    case "cleanup":
      return cleanup(s, ev);
    default:
      return givePriority(s, ev, activeSeat);
  }
}

/**
 * 702.131b-c (engine 0.14.0): ascend on a permanent: a player who controls it and ten or more permanents gets the
 * city's blessing for the rest of the game (checked here, each time state-based actions are, 704.3; 702.131c it's
 * not a state-based action, but it is checked as often).
 */
function ascend(s0: GameState, ev: GameEvent[]): GameState {
  let s = s0;
  for (const seat of living(s)) {
    if (s.seats[seat].cityBlessing) continue;
    const mine = s.zones.battlefield.filter((id) => chars(s, id).controller === seat && !obj(s, id).status.phasedOut);
    if (mine.length < 10 || !mine.some((id) => hasKeyword(s, id, "ascend"))) continue;
    s = setSeat(s, seat, { cityBlessing: true });
    ev.push({ type: "cityBlessing", seat });
  }
  return s;
}

/** 103.8a: in a two-player game the first player skips their first draw step; 103.8c: no one does in multiplayer. */
function skipsDraw(s: GameState): boolean {
  return s.seatOrder.length === 2 && s.turn.number === 1;
}

/**
 * 614.10, 500.7 (engine 0.26.0): is this player's extra turn skipped? A rule { skipExtraTurns: "you" | "opponents" |
 * "each" } (Trouble in Pairs) says whose, relative to its controller.
 */
function extraTurnSkipped(s: GameState, seat: Seat): boolean {
  return rulesInForce(s).some((r) => {
    const who = r.rule.skipExtraTurns;
    return who === "each" || (who === "you" && seat === r.controller) || (who === "opponents" && seat !== r.controller);
  });
}

export function advanceStep(s0: GameState, ev: GameEvent[]): GameState {
  const current = s0.turn.step;
  // 500.4; engine 0.18.0: say which lasting mana ends with this step (the turn, or the combat phase)
  let s = emptyPools(s0, ev, { turn: current === "cleanup" && !s0.turn.cleanupAgain, combat: current === "endCombat" });
  // 514.3a: players got priority during cleanup, so another cleanup step follows.
  if (current === "cleanup" && s.turn.cleanupAgain) {
    s = { ...s, turn: { ...s.turn, cleanupAgain: false }, priority: { seat: null, passedInRow: [] }, pendingDecision: null };
    return beginStep(s, ev);
  }
  if (current === "cleanup") {
    // 500.7: extra turns come right after this one, the most recently created first.
    // After them, play goes on from the player whose regular turn came before them.
    const tags0 = s.gameMemory.extraTurnTags ?? s.gameMemory.extraTurns.map(() => null);
    const keep = s.gameMemory.extraTurns.map((seat) => !s.seats[seat].lost);
    const extra = s.gameMemory.extraTurns.filter((_, i) => keep[i]);
    const tags = tags0.filter((_, i) => keep[i]);
    // 614.10, 500.7 (engine 0.26.0): "If an opponent would begin an extra turn, that player skips that turn instead"
    while (extra.length && extraTurnSkipped(s, extra[0])) {
      ev.push({ type: "turnSkipped", seat: extra[0] });
      extra.shift();
      tags.shift();
    }
    const resume = s.gameMemory.resumeAfter ?? s.turn.activeSeat;
    if (extra.length) {
      const [seat, ...rest] = extra;
      const [tag, ...restTags] = tags;
      return startTurn({ ...s, gameMemory: { ...s.gameMemory, extraTurns: rest, extraTurnTags: restTags, resumeAfter: resume } }, ev, seat, tag ?? undefined);
    }
    const { resumeAfter: _done, ...memory } = s.gameMemory;
    void _done;
    return startTurn({ ...s, gameMemory: memory }, ev, nextLiving(s, resume));
  }
  // 510.4: after a first-strike damage step comes a second combat damage step.
  if (current === "combatDamage" && secondDamageStep(s)) {
    s = { ...s, combat: { ...s.combat!, damageStep: 2 }, priority: { seat: null, passedInRow: [] }, pendingDecision: null };
    return beginStep(s, ev);
  }
  // 511.3: when the end of combat step ends, everything is removed from combat.
  if (current === "endCombat") s = endCombatEffects({ ...s, combat: null, turn: { ...s.turn, attackersDeclared: false } }, ev);
  // 500.8: phases added "after this phase" begin when its last step ends, the most recently added first.
  let queue = s.turn.queue ?? [];
  let resume = s.turn.resume;
  const added = (s.turn.addedPhases ?? []).filter((p) => p.after === current);
  if (added.length) {
    if (!queue.length) resume = STEP_ORDER[STEP_ORDER.indexOf(current) + 1];
    queue = [...added.flatMap((p) => p.steps), ...queue];
  }
  let next: Step;
  if (queue.length) {
    next = queue[0];
    queue = queue.slice(1);
    // 508.8, in an added combat phase too
    if (next === "declareBlockers" && !s.turn.attackersDeclared) {
      next = "endCombat";
      queue = queue.slice(queue.indexOf("endCombat") + 1);
    }
  } else if (resume) {
    next = resume;
    resume = undefined;
  } else next = STEP_ORDER[STEP_ORDER.indexOf(current) + 1];
  if (next === "draw" && skipsDraw(s)) next = "main1";
  // 508.8: with no attackers, the declare blockers and combat damage steps are skipped.
  if (next === "declareBlockers" && !s.turn.attackersDeclared) next = "endCombat";
  const { addedPhases: _a, queue: _q, resume: _r, ...turn } = s.turn;
  void _a;
  void _q;
  void _r;
  const left = (s.turn.addedPhases ?? []).filter((p) => p.after !== current);
  const nextTurn = { ...turn, step: next, ...(left.length ? { addedPhases: left } : {}), ...(queue.length ? { queue } : {}), ...(resume ? { resume } : {}), ...(next === "beginCombat" ? { combats: (turn.combats ?? 0) + 1 } : {}), ...(isMain(next) ? { mains: (turn.mains ?? 0) + 1 } : {}) };
  s = { ...s, turn: nextTurn, priority: { seat: null, passedInRow: [] }, pendingDecision: null };
  return beginStep(s, ev);
}

function cleanup(s0: GameState, ev: GameEvent[]): GameState {
  const seat = s0.turn.activeSeat;
  const hand = s0.zones.hand[seat];
  // 402.2, 514.1: discard down to the maximum hand size, unless an effect says the player has none.
  const excess = s0.seats[seat].lost || noMaxHandSize(s0, seat) ? 0 : hand.length - maxHandSize(s0, seat);
  if (excess > 0) {
    // 514.1: discard down to maximum hand size.
    const [s, id] = nextDecisionId(s0);
    const decision: Decision = {
      id,
      seat,
      kind: "chooseObjects",
      purpose: "discard",
      prompt: `Discard ${excess} card${excess === 1 ? "" : "s"} (maximum hand size)`,
      options: [],
      candidates: hand.slice(),
      min: excess,
      max: excess,
      hiddenFromOthers: true,
    };
    return { ...s, pendingDecision: decision };
  }
  return finishCleanup(s0, ev);
}

function finishCleanup(s0: GameState, ev: GameEvent[]): GameState {
  // 514.2: damage wears off; "until end of turn" effects end (none yet in PR 1).
  let s = s0;
  let any = false;
  for (const id of s.zones.battlefield) {
    const o = obj(s, id);
    if (o.damage || o.deathtouchHit) {
      s = setObj(s, { ...o, damage: 0, deathtouchHit: false });
      any = true;
    }
    // 702.171b (engine 0.35.0): a permanent stays saddled until end of turn
    const o2 = obj(s, id);
    if (o2.marks?.includes("saddled")) s = setObj(s, { ...o2, marks: o2.marks.filter((m) => m !== "saddled") });
  }
  if (any) ev.push({ type: "damageRemoved" });
  s = dropDeadEffects(endTurnEffects(endTurnShields(s), ev));
  // 514.3: normally no player gets priority in cleanup. 514.3a: if a state-based action would happen or
  // something triggered, they do, and then another cleanup step follows.
  s = flushTriggers({ ...s, pendingDecision: null }, ev);
  if (s.pendingTriggers.length || dryRun(() => stateBasedActions(s, [])) !== s) return givePriority({ ...s, turn: { ...s.turn, cleanupAgain: true } }, ev, s.turn.activeSeat);
  return advanceStep(s, ev);
}

function answerDiscard(
  s0: GameState,
  ev: GameEvent[],
  d: Decision,
  choice: Choice,
  refuse: (e: string) => StepResult,
  done: (s: GameState) => StepResult,
): StepResult {
  if (!("objects" in choice)) return refuse("choose the cards to discard");
  const picked = choice.objects;
  const unique = new Set(picked);
  if (unique.size !== picked.length) return refuse("a card was chosen twice");
  if (picked.length < (d.min ?? 0) || picked.length > (d.max ?? Infinity)) return refuse(`choose exactly ${d.min} card(s)`);
  if (!picked.every((id) => d.candidates?.includes(id) && s0.zones.hand[d.seat].includes(id))) return refuse("you can only discard cards in your hand");
  let s = s0;
  for (const id of picked) {
    // the discarded card's new object (400.7), as card-effect discards report it, so "that card" finds it
    [s] = discardObject(s, ev, d.seat, id);
  }
  return done(finishCleanup({ ...s, pendingDecision: null }, ev));
}

// ---------------------------------------------------------------- lands and mana

function resolveFace(s: GameState, id: ObjectId, face: number | undefined, kind: "land" | "cast"): number {
  if (face !== undefined) return face;
  const def = obj(s, id).def;
  return (kind === "land" ? playableLandFaces(def) : castableFaces(def))[0] ?? 0;
}

function landRefusal(s: GameState, seat: Seat, id: ObjectId, face?: number): string | null {
  const o = maybeObj(s, id);
  if (!o) return "that card isn't in your hand";
  // 305.1, 601.3b: lands are played from the hand, or from where a permission allows (Crucible of Worlds);
  // 715.4: a land card on an adventure may be played from exile.
  const fromAdventure = o.zone === "exile" && !!o.onAdventure && o.owner === seat;
  if (!(o.zone === "hand" && o.owner === seat) && !fromAdventure && !(o.zone !== "hand" && permissionFor(s, seat, id, "land")))
    return o.zone === "hand" ? "that card isn't in your hand" : `nothing lets you play lands from ${o.zone === "library" ? "your library" : `the ${o.zone}`}`;
  const faces = playableLandFaces(o.def);
  if (faces.length === 0) return "that card isn't a land";
  if (face !== undefined && !faces.includes(face)) return "that face isn't a land";
  if (face === undefined && faces.length > 1) return "choose which face to play";
  if (s.turn.activeSeat !== seat) return "you can only play a land on your own turn";
  if (!isMain(s.turn.step) || s.zones.stack.length > 0) return "lands are played in a main phase with an empty stack";
  const allowed = landsPerTurn(s, seat);
  if ((s.turnMemory.landsPlayed[seat] ?? 0) >= allowed) return allowed === 1 ? `you've already played a land this turn (${RULES.landPerTurn})` : `you've already played ${allowed} lands this turn (${RULES.landPerTurn}, ${RULES.additionalLands})`;
  return null;
}

function playLand(s1: GameState, ev: GameEvent[], seat: Seat, id: ObjectId, face: number): GameState {
  const o = obj(s1, id);
  // a land played by a permission uses it up for the turn (Muldrotha's land, "once each turn")
  const s0 = o.zone !== "hand" && !(o.zone === "exile" && o.onAdventure) ? noteUse(s1, permissionFor(s1, seat, id, "land")) : s1;
  const [moved, newId] = moveObject(s0, ev, id, "battlefield", { controller: seat, upFace: face });
  let s = moved;
  s = { ...s, turnMemory: { ...s.turnMemory, landsPlayed: { ...s.turnMemory.landsPlayed, [seat]: (s.turnMemory.landsPlayed[seat] ?? 0) + 1 } } };
  ev.push({ type: "landPlayed", seat, object: newId });
  return givePriority(s, ev, seat); // 116.3c: after a special action the player receives priority
}

// ---------------------------------------------------------------- resolving (608)

/**
 * engine 0.33.0: an ability that says it still resolves when its targets are gone (`resolvesWithoutTargets`, Gilded
 * Drake's "If you don't make an exchange, sacrifice Gilded Drake"): 608.2b doesn't remove it; it resolves without
 * the illegal targets.
 */
function resolvesWithoutTargets(o: GameObject): boolean {
  const script = o.def.script;
  if (!script) return false;
  if (o.ability) return o.ability.index >= 0 && script.faces[o.ability.face]?.abilities[o.ability.index]?.resolvesWithoutTargets === true;
  return (script.faces[o.castInfo?.face ?? 0]?.abilities ?? []).some((a) => a.kind === "spell" && a.resolvesWithoutTargets === true);
}

function resolveTop(s00: GameState, ev: GameEvent[]): GameState {
  const top = s00.zones.stack[s00.zones.stack.length - 1];
  let s0 = s00;
  let o = obj(s0, top);
  ev.push({ type: "resolve", object: top });
  // 608.2b: a spell or ability whose every target is now illegal doesn't resolve.
  const { vars, had, anyLegal } = recheckTargets(s0, o);
  // 702.103e (engine 0.30.0): a bestowed Aura spell whose target is illegal stops being bestowed and resolves as a creature spell
  if (had && !anyLegal && isBestowed(o) && o.castInfo) {
    o = { ...o, castInfo: { ...o.castInfo, bestowFailed: true }, targets: {} };
    s0 = setObj(s0, o);
  } else if (had && !anyLegal && !resolvesWithoutTargets(o)) {
    ev.push({ type: "fizzle", object: top });
    return leaveStack(s0, ev, top, "graveyard");
  }
  const info = o.castInfo;
  const face = o.ability ? o.ability.face : info?.face ?? 0;
  const trig = stackTrigger(o);
  const tv = o.ability?.trigger;
  // 603.4: an intervening "if" is checked again on resolution; if it's false now, the ability does nothing.
  const srcInfo = triggerSourceCast(s0, o); // 107.3m, 702.74a: how the trigger's source was cast
  if (trig?.if !== undefined && tv && !test(s0, { controller: o.controller, self: selfOf(o), vars: { ...tv.vars, ...vars }, x: srcInfo?.x ?? 0, castWith: castWords(srcInfo), moved: tv.moved }, trig.if as never)) {
    ev.push({ type: "triggerRemoved", source: selfOf(o), reason: "its condition is no longer true (603.4)" });
    return leaveStack(s0, ev, top, "graveyard");
  }
  const permanent = !o.ability && isPermanentFace(printedFace(o));
  // PR 5: a manual card (no script) with rules text, or an ability put on the stack by hand, resolves by hand.
  if (!permanent && resolvesByHand(o)) return beginManualResolve(s0, ev, top);
  const plan = planFor(s0, o, { seat: o.controller, face, via: info?.bestowFailed ? undefined : info?.via, modes: modesOf(o), kicked: info?.kicked, x: xOf(o), targets: o.targets ?? {} });
  if (permanent) {
    // 608.3: a permanent spell enters the battlefield under its controller's control, as the face cast.
    // 702.62a (engine 0.18.0): a creature spell cast by suspend gains haste (kept while it stays on the battlefield)
    // engine 0.21.0: 702.109a dash, 702.152a blitz: "as long as this permanent's dash / blitz cost was paid, it has
    // haste" (and for blitz, "When this permanent is put into a graveyard from the battlefield, draw a card")
    const grant: Json[] | null = info?.gainsHaste || info?.via === "dash" ? [{ keyword: "haste" }] : info?.via === "blitz" ? [{ keyword: "haste" }, BLITZ_DRAW] : null;
    const haste: NonNullable<MoveOptions["effects"]> = grant ? [{ controller: o.controller, source: top, sourceCard: o.cardId, name: info?.via === "dash" || info?.via === "blitz" ? info.via : "suspend", parts: [{ layer: "6" as const, op: "gainAbility", arg: grant }], vars: {}, until: "never" as const }] : [];
    // 106.6 (engine 0.23.0): rider mana "it gains haste until end of turn" (Arena of Glory)
    if (info?.riderHaste) haste.push({ controller: o.controller, source: top, sourceCard: o.cardId, name: "haste", parts: [{ layer: "6" as const, op: "gainAbility", arg: [{ keyword: "haste" }] }], vars: {}, until: "endOfTurn" });
    // 106.6, 614.1c (engine 0.22.0): "it enters with ... additional +1/+1 counters" from rider mana spent on it (Opal Palace)
    const riderCounters: Record<string, number> = {};
    for (const r of info?.riderCounters ?? []) {
      const n = Math.max(0, numberOf(s0, { controller: r.controller, self: r.source, vars: { spell: [{ o: top }] }, x: 0, castWith: [] }, r.amount as Json));
      if (n > 0) riderCounters[r.kind] = (riderCounters[r.kind] ?? 0) + n;
    }
    const moved = moveObject(s0, ev, top, "battlefield", { controller: o.controller, upFace: o.status.upFace, ...(info?.via === "sneak" ? { tapped: true } : {}), ...(o.status.faceDown ? { faceDown: o.status.faceDown } : {}), ...(haste.length ? { effects: haste } : {}), ...(Object.keys(riderCounters).length ? { counters: riderCounters } : {}) });
    let s = moved[0];
    const id = moved[1];
    // 303.4f: an Aura spell enters attached to the object it targeted.
    if (printedFace(o).subtypes.includes("Aura") || isBestowed(o)) {
      const target = (vars.enchant ?? Object.values(vars)[0] ?? [])[0];
      if (target && "o" in target && maybeObj(s, target.o)) {
        s = setObj(s, { ...obj(s, id), attachedTo: target.o });
        ev.push({ type: "attached", object: id, to: target.o });
      } else if (target && "p" in target && !s.seats[target.p]?.lost) s = setObj(s, { ...obj(s, id), attachedPlayer: target.p }); // 303.4f (engine 0.30.0): enchant player

    }
    // 702.185a: "If this spell's warp cost was paid, exile the permanent this spell becomes at the beginning of the
    // next end step. Its owner may cast this card after the current turn has ended for as long as it remains exiled."
    if (info?.via === "warp") s = warpDelayed(s, ev, o, id);
    // 702.190b (engine 0.35.0): a sneaked permanent enters tapped and attacking what the returned creature attacked
    if (info?.via === "sneak" && maybeObj(s, id) && o.paid?.paidReturnedTarget) s = enterAttacking(s, { controller: o.controller, self: id, vars: { t: o.paid.paidReturnedTarget }, x: 0, castWith: [] }, [id], "$t");
    // 702.109a: "return the permanent this spell becomes to its owner's hand at the beginning of the next end step";
    // 702.152a: "sacrifice the permanent this spell becomes at the beginning of the next end step"
    // engine 0.30.0 (Necromancy): cast as though it had flash at a time a sorcery couldn't have been: sacrificed at the
    // beginning of the next cleanup step (514.3a: that trigger gives players priority in the cleanup step)
    if (info && !info.sorceryTime && !o.isCopy && faceKeyword(o, face, "flash")?.cleanupSacrifice) s = endStepDelayed(s, ev, o, id, [{ sacrifice: "$__alt" }], "cleanup");
    if (info?.via === "dash" || info?.via === "blitz") s = endStepDelayed(s, ev, o, id, info.via === "dash" ? [{ bounce: "$__alt" }] : [{ sacrifice: "$__alt" }]);
    // PR 5: a manual permanent with rules text: its controller does what it says as it enters (counters it
    // enters with, its power and toughness, "when this enters") before state-based actions look at it.
    if (resolvesByHand(o)) return beginManualResolve(s, ev, id);
    return s;
  }
  if (o.ability && !stackActivatable(o) && !trig) return leaveStack(s0, ev, top, "graveyard");
  // 603.5: an optional triggered ability ("you may") asks as it resolves.
  const effect0 = trig?.optional ? [{ may: { prompt: `Use ${chars(s0, top).name}'s ability?`, do: plan.effect } }] : plan.effect;
  // 702.174j (engine 0.16.0): an instant's or sorcery's gift happens before its other effects
  const giftKw = !o.ability && info?.gift !== undefined ? faceKeyword(o, face, "gift") : undefined;
  const effect = giftKw ? [{ __gift: { gift: giftKw.gift as string } }, ...effect0] : effect0;
  // engine 0.17.0: "if this is the second time this ability has resolved this turn" (a new object starts again, 400.7)
  const resKey = o.ability ? `${selfOf(o)}:${o.ability.face}:${o.ability.index}` : null;
  const timesResolved = resKey ? (s0.turnMemory.resolved?.[resKey] ?? 0) + 1 : 0;
  const s1 = resKey ? { ...s0, turnMemory: { ...s0.turnMemory, resolved: { ...(s0.turnMemory.resolved ?? {}), [resKey]: timesResolved } } } : s0;
  const resolution = newResolution({
    object: top,
    controller: o.controller,
    self: selfOf(o),
    castWith: castWords(info ?? srcInfo, !!o.isCopy),
    x: xOf(o) ?? srcInfo?.x ?? 0,
    divide: o.divide ?? {},
    effect: effect as typeof plan.effect,
    vars: { ...(o.paid ?? {}), ...(tv?.vars ?? {}), ...vars, ...(resKey ? { __resolvedThisTurn: timesResolved } : {}) },
    chosen: o.targets ?? {},
  });
  return runResolution({ ...s1, resolving: tv ? { ...resolution, moved: { ...tv.moved } } : resolution }, ev);
}

/** 702.152a: the ability a blitzed permanent has while its blitz cost was paid. */
const BLITZ_DRAW: Json = { kind: "triggered", when: { event: "dies", object: "self" }, effect: [{ draw: 1 }] };

/** 702.109a, 702.152a: a delayed trigger at the beginning of the next end step that acts on the permanent (if it's still that object). */
function endStepDelayed(s: GameState, ev: GameEvent[], spell: GameObject, id: ObjectId, effect: Json[], step = "end"): GameState {
  ev.push({ type: "delayedCreated", seat: spell.controller, source: id });
  const d = { id: s.nextTimestamp, controller: spell.controller, source: id, sourceCard: spell.cardId, def: spell.def, when: { event: "beginStep", step }, effect, vars: { __alt: [{ o: id }] }, moved: {} };
  return { ...s, nextTimestamp: s.nextTimestamp + 1, delayedTriggers: [...s.delayedTriggers, d as never] };
}

/** 702.185a: the delayed trigger a warped permanent gets (it isn't a triggered ability of the card itself). */
function warpDelayed(s: GameState, ev: GameEvent[], spell: GameObject, id: ObjectId): GameState {
  const when = { event: "beginStep", step: "end" };
  const effect = [{ __warpExile: { object: "$warped", afterTurn: s.turn.number } }];
  ev.push({ type: "delayedCreated", seat: spell.controller, source: id });
  const d = { id: s.nextTimestamp, controller: spell.controller, source: id, sourceCard: spell.cardId, def: spell.def, when, effect, vars: { warped: [{ o: id }] }, moved: {} };
  return { ...s, nextTimestamp: s.nextTimestamp + 1, delayedTriggers: [...s.delayedTriggers, d] };
}

// ---------------------------------------------------------------- state-based actions (704)

/**
 * engine 0.30.0: things that stop being true without a state-based action. 702.95e: a soulbond pair ends once either creature leaves the battlefield, stops being a creature
 * or comes under another player's control. Not a state-based action; it just stops being true, so it is no event.
 */
/** 702.16c-d, 704.5m-n (engine 0.36.0): does the permanent it's attached to have protection from this Aura or Equipment? */
function attachmentProtected(s: GameState, id: ObjectId, c: { colors: string[]; controller: Seat }, host: ObjectId): boolean {
  const hc = chars(s, host);
  const kws = hc.keywords.filter((k) => !((k as { keepsAttached?: string }).keepsAttached === "you" && c.controller === hc.controller));
  return protectedFrom(kws, c.colors, { s, id, holder: hc.controller });
}

/** 303.4, 704.5m (engine 0.30.0): an Aura whose enchant ability names a zone off the battlefield, legally on a card there. */
function enchantsOutside(s: GameState, id: ObjectId, c: Characteristics, host: GameObject): boolean {
  return c.keywords.some((k) => {
    if (k.keyword !== "enchant") return false;
    const sel = (k as { select?: Json }).select;
    if (!sel || typeof sel !== "object" || Array.isArray(sel) || (sel as JsonObject).zone !== host.zone) return false;
    return matches(s, { controller: c.controller, self: id, vars: {}, x: 0, castWith: [] }, { o: host.id }, sel);
  });
}

function rulesCleanup(s0: GameState): GameState {
  let s = s0;
  for (const id of s0.zones.battlefield) {
    const o = obj(s, id);
    // 702.103f (engine 0.30.0): a bestowed Aura whose creature left (or stopped being a creature, or it can't enchant
    // it) becomes unattached, stops being bestowed and is a creature again, instead of going to the graveyard
    if (o.attachedTo !== null && typeof o.attachedTo === "number" && o.def.script?.faces[o.status.upFace ?? 0]?.abilities.some((a) => a.kind === "keyword" && a.keyword === "bestow")) {
      const host = maybeObj(s, o.attachedTo);
      if (!host || host.zone !== "battlefield" || !chars(s, host.id).types.includes("Creature")) s = { ...setObj(s, { ...o, attachedTo: null, timestamp: s.nextTimestamp }), nextTimestamp: s.nextTimestamp + 1 };
    }
    if (o.pairedWith === undefined) continue;
    const mate = pairedOf(s, id);
    const c = chars(s, id);
    if (mate !== null && c.types.includes("Creature") && chars(s, mate).types.includes("Creature") && chars(s, mate).controller === c.controller) continue;
    const { pairedWith: _was, ...rest } = obj(s, id);
    void _was;
    s = setObj(s, rest);
    const m = mate !== null ? obj(s, mate) : undefined;
    if (m?.pairedWith === id) {
      const { pairedWith: _w2, ...r2 } = m;
      void _w2;
      s = setObj(s, r2);
    }
  }
  return s;
}

export function stateBasedActions(s0: GameState, ev: GameEvent[]): GameState {
  let s = startEngines(ascend(s0, ev), ev);
  for (let guard = 0; guard < 1000; guard++) {
    // Events of the last pass trigger before the next (each pass's events are simultaneous, 704.3).
    if (guard > 0) s = flushTriggers(s, ev);
    s = rulesCleanup(s);
    const losers: [Seat, string][] = [];
    for (const seat of living(s)) {
      const p = s.seats[seat];
      if (p.life <= 0) losers.push([seat, `life total 0 or less (${RULES.sbaLife})`]);
      else if (p.drewFromEmpty) losers.push([seat, `drew from an empty library (${RULES.sbaEmptyDraw})`]);
      else if (p.poison >= 10) losers.push([seat, `10 or more poison counters (${RULES.sbaPoison})`]);
      else if (Object.values(p.commanderDamage).some((n) => n >= 21)) losers.push([seat, `21 or more combat damage from one commander (${RULES.sbaCommanderDamage})`]);
    }
    // engine 0.15.0: a player who can't lose the game doesn't (Platinum Angel); the condition stays true meanwhile
    for (let i = losers.length - 1; i >= 0; i--) if (cantLose(s, losers[i][0])) losers.splice(i, 1);
    const dying: ObjectId[] = [];
    const destroyed: ObjectId[] = []; // 704.5g-h destroy (regeneration can replace it, 614.8); the rest just go

    const unattach: ObjectId[] = [];
    const annihilate: ObjectId[] = [];
    const reprotect: ObjectId[] = []; // 704.5x-y (engine 0.32.0)
    // 704.5d: a token that has left the battlefield ceases to exist.
    const gone: ObjectId[] = [];
    // 704.5e (engine 0.29.0): so does a copy of a card outside the stack and the battlefield (a copy not cast, 707.12)
    for (const zone of ["graveyard", "hand", "library"] as const) for (const seat of s.seatOrder) for (const id of s.zones[zone][seat] ?? []) if (obj(s, id).isToken || obj(s, id).isCopy) gone.push(id);
    // 723.3c (engine 0.31.0): except a prepared permanent's prepare spell copy, while that permanent stays prepared
    for (const id of [...s.zones.exile, ...s.zones.command]) if (obj(s, id).isToken || (obj(s, id).isCopy && !preparedCopyKept(s, obj(s, id)))) gone.push(id);
    // 704.5s (engine 0.29.0): of the Role tokens one player controls on one permanent, only the newest stays
    const newestRole = new Map<string, GameObject>();
    for (const id of s.zones.battlefield) {
      const c = chars(s, id);
      const o = obj(s, id);
      if (c.subtypes.includes("Role") && typeof o.attachedTo === "number") {
        const key = `${o.attachedTo}:${c.controller}`;
        const was = newestRole.get(key);
        if (was) dying.push(was.timestamp < o.timestamp ? was.id : id);
        if (!was || was.timestamp < o.timestamp) newestRole.set(key, o);
      }
      const indestructible = hasKeyword(s, id, "indestructible");
      if (c.types.includes("Creature") && c.toughness !== null) {
        if (c.toughness <= 0) dying.push(id); // 704.5f
        else if (o.damage >= c.toughness && !indestructible) destroyed.push(id); // 704.5g, 702.12b
        else if (o.deathtouchHit && o.damage > 0 && !indestructible) destroyed.push(id); // 704.5h
      } else if (c.types.includes("Planeswalker") && (o.counters.loyalty ?? 0) <= 0) dying.push(id); // 704.5i
      // engine 0.32.0: battles. 704.5v: a Siege with defense 0 goes, unless it is the source of a triggered ability
      // that hasn't left the stack (its own "when the last defense counter is removed"); 704.5w: any other battle with 0
      if (c.types.includes("Battle")) {
        if ((o.counters.defense ?? 0) <= 0 && (!c.subtypes.includes("Siege") || !waitingTriggerFrom(s, id))) dying.push(id);
        // 704.5x: no protector in the game (and nothing attacking it); 704.5y: a protector who can't be its protector
        const p = o.protector;
        if (p === undefined || s.seats[p]?.lost || !protectorChoices(s, id).includes(p)) {
          const gone = p === undefined || !!s.seats[p]?.lost;
          if (!(gone && s.combat?.attackers.some((a) => "o" in a.target && a.target.o === id))) reprotect.push(id);
        }
      }
      const host = typeof o.attachedTo === "number" ? maybeObj(s, o.attachedTo) : undefined;
      // 704.5m; engine 0.30.0: an Aura attached to a player stays while that player is in the game
      // engine 0.30.0 (303.4, 704.5m): "enchant creature card in a graveyard" (Animate Dead) is legal on a card there
      // engine 0.36.0 (702.16c-d, 704.5m-n): an Aura or Equipment the host has protection from falls off; protection
      // with keepsAttached: "you" (Benevolent Blessing) doesn't remove its controller's own Auras and Equipment
      const shielded = host?.zone === "battlefield" && attachmentProtected(s, id, c, host.id);
      if (c.subtypes.includes("Aura") && (o.attachedPlayer !== undefined ? !!s.seats[o.attachedPlayer]?.lost : !host || (host.zone !== "battlefield" && !enchantsOutside(s, id, c, host)) || shielded)) dying.push(id);
      if (c.subtypes.includes("Equipment") && o.attachedTo !== null && (!host || host.zone !== "battlefield" || !chars(s, host.id).types.includes("Creature") || shielded)) unattach.push(id); // 704.5n
      // engine 0.32.1: 704.5p, a permanent that isn't an Aura, Equipment or Fortification (a transformed Dowsing Dagger)
      else if (o.attachedTo !== null && o.attachedTo !== undefined && !c.subtypes.includes("Aura") && !c.subtypes.includes("Equipment") && !c.subtypes.includes("Fortification")) unattach.push(id);
      if ((o.counters["+1/+1"] ?? 0) > 0 && (o.counters["-1/-1"] ?? 0) > 0) annihilate.push(id); // 704.5q
    }
    const sagas = sagasToSacrifice(s); // 715.4
    const dungeons = finishedDungeons(s, (id) => waitingTriggerFrom(s, id)); // 704.5t (engine 0.36.0)
    if (losers.length === 0 && dying.length === 0 && destroyed.length === 0 && gone.length === 0 && unattach.length === 0 && annihilate.length === 0 && sagas.length === 0 && reprotect.length === 0 && dungeons.length === 0) return s;
    for (const d of dungeons) s = completeDungeon(s, ev, d);
    // engine 0.33.0: these happen at once (704.3), so a permanent leaving here still replaces the others' events
    const before = s;
    simultaneously(before, () => {
      for (const id of sagas) if (maybeObj(s, id)?.zone === "battlefield" && !dying.includes(id)) [s] = sacrificeObject(s, ev, id);
      for (const id of new Set(dying)) {
      if (maybeObj(s, id)?.zone !== "battlefield") continue;
      const aura = chars(s, id).subtypes.includes("Aura");
      let nid: ObjectId;
      [s, nid] = moveObject(s, ev, id, "graveyard");
      // 400.7f (engine 0.19.0): a trigger of an Aura whose permanent left can find the card it became in the graveyard
      // when the Aura got there by this state-based action ("return this card", Gift of Immortality)
      if (aura && maybeObj(s, nid)?.zone === "graveyard" && s.pendingTriggers.some((t) => t.source === id))
        s = { ...s, pendingTriggers: s.pendingTriggers.map((t) => (t.source === id ? { ...t, source: nid, trigger: { ...t.trigger, moved: { ...(t.trigger.moved ?? {}), [id]: nid } } } : t)) };
    }
      for (const id of new Set(destroyed)) if (!dying.includes(id) && maybeObj(s, id)?.zone === "battlefield") [s] = destroyObject(s, ev, id);
    });
    for (const id of gone) if (maybeObj(s, id)) s = ceaseToExist(s, ev, id);
    for (const id of unattach) if (maybeObj(s, id)) s = setObj(s, { ...obj(s, id), attachedTo: null });
    for (const id of annihilate) {
      if (!maybeObj(s, id)) continue;
      const o = obj(s, id);
      const n = Math.min(o.counters["+1/+1"], o.counters["-1/-1"]);
      const counters: Record<string, number> = { ...o.counters, "+1/+1": o.counters["+1/+1"] - n, "-1/-1": o.counters["-1/-1"] - n };
      for (const k of ["+1/+1", "-1/-1"]) if (counters[k] === 0) delete counters[k];
      s = setObj(s, { ...o, counters });
    }
    // 704.5x-y: its controller chooses an appropriate player to protect it; if none can be chosen, it goes to its
    // owner's graveyard
    for (const id of reprotect) {
      if (dying.includes(id) || maybeObj(s, id)?.zone !== "battlefield") continue;
      if (protectorChoices(s, id).length) s = chooseProtector(s, ev, id);
      else [s] = moveObject(s, ev, id, "graveyard");
    }
    for (const [seat, reason] of losers) s = eliminate(s, ev, seat, reason);
    if (s.over) return s;
  }
  return drawGame(s, ev, `state-based actions didn't settle (${RULES.loopGuard})`);
}

/** 704.5v (engine 0.32.0): is this object the source of a triggered ability that has triggered but not left the stack? */
function waitingTriggerFrom(s: GameState, id: ObjectId): boolean {
  if (s.pendingTriggers.some((t) => t.source === id)) return true;
  return s.zones.stack.some((x) => {
    const o = obj(s, x);
    return !!o.ability?.trigger && o.ability.source === id;
  });
}

/**
 * After a concession (800.4a): if the leaver was the one deciding, the game goes on from where it was.
 * If they were the active player, their turn goes on without them (800.4j).
 */
function afterLoss(s0: GameState, ev: GameEvent[]): GameState {
  let s = s0;
  if (s.over || s.pendingDecision) return s;
  if (s.mulligan) return resumeMulligans(s, ev, firstTurn(ev));
  // A manual card that was resolving for the player who left: it's done (800.4a took their objects already).
  if (s.manualResolving) return finishManualResolve(s, ev);
  // A resolution waiting on the player who left goes on without that choice (800.4a simplification).
  if (s.resolving && !s.resolving.waiting) {
    s = runResolution(s, ev);
    if (s.pendingDecision || s.over) return s;
    return afterResolving(s, ev);
  }
  const combat = resumeCombat(s, ev, priorityToActive(ev));
  if (combat) return combat;
  if (s.turn.step === "cleanup" && s.priority.seat === null) return finishCleanup(s, ev);
  const active = s.turn.activeSeat;
  const holder = s.priority.seat ?? active;
  return givePriorityKeepPasses(s, ev, s.seats[holder].lost ? nextLiving(s, holder) : holder);
}
