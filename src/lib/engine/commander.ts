// Commander rules that need a choice (903), the legend rule (704.5j) and the companion special action
// (116.2g, 702.139a).
//
// State-based actions with a choice in them can't run inside the plain state-based action loop, because
// the engine never waits. So the loop does every automatic one first; then, before anyone gets priority,
// `sbaChoice` asks the next player who has a choice to make (in APNAP order). The answer is applied, and
// state-based actions are checked again. Tax (903.8) lives in play.ts with the rest of casting.

import { chars, rulesInForce } from "./chars";
import { ruleCovers } from "./restrictions";
import { apnap } from "./lang/eval";
import { tapPlan } from "./lang/run";
import { parseCost, payFromPool, planAutoPay } from "./mana";
import { manaSources } from "./play";
import { RULES } from "./rules-refs";
import { createInHand, maybeObj, nextDecisionId, obj, setSeat } from "./state";
import { moveObject } from "./replace";
import type { Choice, Decision, GameEvent, GameState, ObjectId, Seat } from "./types";

// ---------------------------------------------------------------- choices inside state-based actions

/** 903.9a: commanders that went to a graveyard or exile since the last check and weren't offered yet. */
function commandersToOffer(s: GameState): ObjectId[] {
  const out: ObjectId[] = [];
  const offered = new Set(s.gameMemory.commanderOffered);
  for (const seat of s.seatOrder) for (const id of s.zones.graveyard[seat] ?? []) if (obj(s, id).isCommander && !offered.has(id)) out.push(id);
  for (const id of s.zones.exile) if (obj(s, id).isCommander && !offered.has(id)) out.push(id);
  return out;
}

/** 704.5j: groups of two or more legendary permanents with the same name and controller. */
function legendGroups(s: GameState): { seat: Seat; ids: ObjectId[] }[] {
  const groups = new Map<string, { seat: Seat; ids: ObjectId[] }>();
  // engine 0.17.0: "The legend rule doesn't apply to permanents you control" (Mirror Box, Sakashima)
  const off = rulesInForce(s).filter((r) => r.rule.noLegendRule !== undefined);
  for (const id of s.zones.battlefield) {
    const c = chars(s, id);
    if (!c.supertypes.includes("Legendary")) continue;
    if (off.some((r) => ruleCovers(r.rule.noLegendRule, r.controller, c.controller))) continue;
    const key = `${c.controller}:${c.name}`;
    const g = groups.get(key) ?? { seat: c.controller, ids: [] };
    g.ids.push(id);
    groups.set(key, g);
  }
  return [...groups.values()].filter((g) => g.ids.length > 1);
}

/**
 * The next choice a state-based action needs, as a pending decision, or null when there's none. Asked in
 * APNAP order (101.4): the active player's choices first.
 */
export function sbaChoice(s0: GameState, ev: GameEvent[]): GameState | null {
  const order = apnap(s0);
  const rank = (seat: Seat) => {
    const i = order.indexOf(seat);
    return i < 0 ? order.length : i;
  };
  // Forget offers for objects that are gone, so the list stays short.
  const live = s0.gameMemory.commanderOffered.filter((id) => maybeObj(s0, id));
  const s = live.length === s0.gameMemory.commanderOffered.length ? s0 : { ...s0, gameMemory: { ...s0.gameMemory, commanderOffered: live } };

  const legend = legendGroups(s).sort((a, b) => rank(a.seat) - rank(b.seat))[0];
  if (legend) {
    const [s1, id] = nextDecisionId(s);
    const name = chars(s, legend.ids[0]).name;
    const d: Decision = {
      id,
      seat: legend.seat,
      kind: "legendRule",
      prompt: `Legend rule: choose the ${name} to keep; the others go to the graveyard (${RULES.sbaLegend})`,
      options: [],
      candidates: legend.ids,
      min: 1,
      max: 1,
      default: { objects: [legend.ids[0]] },
      hiddenFromOthers: false,
    };
    return { ...s1, pendingDecision: d };
  }

  const offer = commandersToOffer(s).sort((a, b) => rank(obj(s, a).owner) - rank(obj(s, b).owner))[0];
  if (offer !== undefined) {
    const o = obj(s, offer);
    if (s.seats[o.owner].lost) return { ...s, gameMemory: { ...s.gameMemory, commanderOffered: [...s.gameMemory.commanderOffered, offer] } };
    // The owner chose "always": it goes to the command zone without a question.
    if (s.seats[o.owner].commanderAlways) {
      const marked: GameState = { ...s, gameMemory: { ...s.gameMemory, commanderOffered: [...s.gameMemory.commanderOffered, offer] } };
      return moveObject(marked, ev, offer, "command")[0];
    }
    const [s1, id] = nextDecisionId(s);
    const d: Decision = {
      id,
      seat: o.owner,
      kind: "commanderToCommandZone",
      prompt: `Put ${chars(s, offer).name} into the command zone? (${RULES.commanderToCommandSba})`,
      source: offer,
      options: [],
      candidates: [offer],
      default: { yes: true },
      hiddenFromOthers: false,
    };
    return { ...s1, pendingDecision: d };
  }
  return s === s0 ? null : s;
}

/** Applies an answer to a state-based action's choice. A string is a refusal. */
export function answerSbaChoice(s0: GameState, ev: GameEvent[], d: Decision, choice: Choice): GameState | string {
  let s: GameState = { ...s0, pendingDecision: null };
  if (d.kind === "legendRule") {
    if (!("objects" in choice) || choice.objects.length !== 1 || !d.candidates?.includes(choice.objects[0])) return "choose one of them to keep";
    for (const id of d.candidates) if (id !== choice.objects[0] && maybeObj(s, id)) [s] = moveObject(s, ev, id, "graveyard");
    return s;
  }
  if (d.kind === "commanderToCommandZone") {
    if (!("yes" in choice)) return "answer yes or no";
    const id = d.source!;
    s = { ...s, gameMemory: { ...s.gameMemory, commanderOffered: [...s.gameMemory.commanderOffered, id] } };
    if (choice.yes && choice.always) {
      s = { ...s, seats: { ...s.seats, [d.seat]: { ...s.seats[d.seat], commanderAlways: true } } };
      ev.push({ type: "preferenceSet", seat: d.seat, commanderAlways: true });
    }
    if (choice.yes && maybeObj(s, id)) [s] = moveObject(s, ev, id, "command");
    return s;
  }
  return "not a state-based action choice";
}

export const SBA_CHOICES = new Set(["legendRule", "commanderToCommandZone"]);

// ---------------------------------------------------------------- companion (116.2g)

const COMPANION_COST = "{3}";

/** Why the seat can't put its companion into its hand now, or null if it can. */
export function companionRefusal(s: GameState, seat: Seat): string | null {
  if (!s.gameMemory.companions[seat]) return "you have no companion outside the game (or you already put it into your hand)";
  const main = s.turn.step === "main1" || s.turn.step === "main2";
  if (s.turn.activeSeat !== seat || !main || s.zones.stack.length > 0) return `only in a main phase of your turn with an empty stack (${RULES.companion})`;
  if (!planAutoPay(s.seats[seat].pool, parseCost(COMPANION_COST), manaSources(s, seat))) return `you can't pay ${COMPANION_COST}`;
  return null;
}

/** Pays {3} (auto-pay) and puts the companion into its owner's hand. The player keeps priority. */
export function takeCompanion(s0: GameState, ev: GameEvent[], seat: Seat): GameState {
  const cost = parseCost(COMPANION_COST);
  const plan = planAutoPay(s0.seats[seat].pool, cost, manaSources(s0, seat))!;
  let s = tapPlan(s0, ev, seat, plan);
  const before = s.seats[seat].pool;
  const after = payFromPool(before, cost)!;
  s = setSeat(s, seat, { pool: after });
  const spent = Object.fromEntries(Object.entries(before).map(([k, v]) => [k, v - after[k as keyof typeof after]]).filter(([, v]) => v));
  ev.push({ type: "manaSpent", seat, mana: spent });
  const def = s.gameMemory.companions[seat];
  const { [seat]: _used, ...rest } = s.gameMemory.companions;
  void _used;
  s = { ...s, gameMemory: { ...s.gameMemory, companions: rest } };
  const [next, id] = createInHand(s, def, seat);
  ev.push({ type: "companion", seat, object: id });
  return next;
}
