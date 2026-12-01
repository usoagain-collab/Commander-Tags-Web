// Combat (506-511) with the attack multiple players option (802), the Commander default (903.2).
// Every turn-based action here is a Decision for one seat at a time: the active player declares attackers
// (508.1), each defending player in APNAP order declares blockers (509.1, 802.4), the active player divides
// damage where a choice exists (510.1), then all combat damage is dealt at once (510.2). A first-strike
// damage step comes first when any attacker or blocker has first strike or double strike (510.4).
//
// The engine owns priority, so each function here takes `then`: what to do once the turn-based action is
// over (give the active player priority). Nothing here mutates; every function returns a new state.

import { chars, hasKeyword } from "./chars";
import { apnap, selectAll, test } from "./lang/eval";
import type { Json } from "./lang/script-types";
import { exertObject } from "./exert";
import { dealDamage, protectedFrom } from "./lang/run";
import { assignsAsUnblocked, attackCountRefusal, attackLimits, attackPlayerRequirements, attackRequirements, attackTargetForbidden, attackTax, attacksDespiteDefender, blockAllowed, damageByToughness, blockLimitOf, blockersLeft, blocksAllowed, restricted } from "./restrictions";
import { phyrexianCount, withPhyrexianLife } from "./mana";
import { payCostNow } from "./lang/run";
import { RULES } from "./rules-refs";
import { maybeObj, nextDecisionId, obj, setTapped } from "./state";
import type { Choice, Combat, Decision, GameEvent, GameState, ObjectId, Ref, Seat } from "./types";

type Then = (s: GameState) => GameState;

export const emptyCombat = (): Combat => ({ attackers: [], blockers: [], blocked: [], toBlock: null, firstStrikers: null, damageStep: 0, assigned: [], toAssign: null });

const combatOf = (s: GameState): Combat => s.combat ?? emptyCombat();
const withCombat = (s: GameState, patch: Partial<Combat>): GameState => ({ ...s, combat: { ...combatOf(s), ...patch } });

/** 506.4: a creature that left the battlefield or stopped being a creature is out of combat. */
export function inPlayCreature(s: GameState, id: ObjectId): boolean {
  const o = maybeObj(s, id);
  return !!o && o.zone === "battlefield" && chars(s, id).types.includes("Creature");
}

const refKey = (r: Ref) => ("o" in r ? `o${r.o}` : `p${r.p}`);

function ask(s0: GameState, d: Omit<Decision, "id">): GameState {
  const [s, id] = nextDecisionId(s0);
  return { ...s, pendingDecision: { ...d, id } };
}

// ---------------------------------------------------------------- declaring attackers (508.1)

/** Creatures the active player could attack with (508.1a, 302.6, 702.3b defender). */
export function attackCandidates(s: GameState): ObjectId[] {
  const seat = s.turn.activeSeat;
  if (s.seats[seat].lost) return [];
  return s.zones.battlefield.filter((id) => {
    const o = obj(s, id);
    if (chars(s, id).controller !== seat || o.status.tapped || !chars(s, id).types.includes("Creature")) return false;
    // 508.1a (engine 0.32.0): a creature that is also a battle can't attack
    if (chars(s, id).types.includes("Battle")) return false;
    if (o.summoningSick && !hasKeyword(s, id, "haste")) return false;
    // 508.1c: restrictions ("can't attack") from rule effects
    return (!hasKeyword(s, id, "defender") || attacksDespiteDefender(s, id)) && !restricted(s, "cantAttack", id);
  });
}

/**
 * 802.2, 506.2, 506.3: every opponent still in the game, the planeswalkers they control, and (engine 0.32.0) the
 * battles they protect (310.9b: a battle's protector never attacks it; a Siege can be attacked by its own controller).
 */
export function attackTargets(s: GameState): Ref[] {
  const seat = s.turn.activeSeat;
  const out: Ref[] = apnap(s)
    .filter((p) => p !== seat)
    .map((p) => ({ p }));
  for (const id of s.zones.battlefield) {
    const c = chars(s, id);
    if (c.types.includes("Battle")) {
      const p = obj(s, id).protector;
      if (p !== undefined && p !== seat && !s.seats[p].lost) out.push({ o: id });
    } else if (c.types.includes("Planeswalker") && c.controller !== seat && !s.seats[c.controller].lost) out.push({ o: id });
  }
  return out;
}

/**
 * The seat an attack target belongs to: the player, the planeswalker's controller, or (310.9d, 508.5) the battle's
 * protector. A permanent that is both a battle and a planeswalker counts as the battle (its protector).
 */
export function attackedSeat(s: GameState, r: Ref): Seat | null {
  if ("p" in r) return r.p;
  const o = maybeObj(s, r.o);
  if (!o || o.zone !== "battlefield") return null;
  const c = chars(s, r.o);
  if (c.types.includes("Battle")) return o.protector ?? null;
  return c.controller;
}

const defenderSeat = (s: GameState, r: Ref): Seat => attackedSeat(s, r) ?? -1;

/** The declare attackers step begins: ask the active player, or move on when nothing can attack. */
export function beginDeclareAttackers(s0: GameState, ev: GameEvent[], then: Then): GameState {
  const s = { ...s0, combat: emptyCombat() };
  const candidates = attackCandidates(s);
  const refs = attackTargets(s);
  if (candidates.length === 0 || refs.length === 0) return then(s);
  // 508.1d: the default answer obeys every requirement (each creature that must attack, at a target it may pick)
  const must = attackRequirements(s, candidates);
  // 508.1d: a requirement never makes a player pay an attack cost, so the default leaves out taxed attacks
  // engine 0.24.0 (508.1c): nor a target it can't attack ("can't attack its owner")
  const free = (attacker: ObjectId) => refs.filter((r) => !attackTax(s, [{ attacker, target: r }]) && !attackTargetForbidden(s, attacker, r));
  const toPlayer = attackPlayerRequirements(s, candidates);
  const attacks = [...must]
    .map(([attacker, avoid]) => ({ attacker, target: free(attacker).find((r) => "p" in r && r.p === toPlayer.get(attacker)) ?? free(attacker).find((r) => !avoid.includes(defenderSeat(s, r))) ?? free(attacker)[0] }))
    .filter((a) => a.target !== undefined);
  return ask(s, {
    seat: s.turn.activeSeat,
    kind: "declareAttackers",
    prompt: "Declare attackers",
    options: [],
    candidates,
    refs,
    default: { attacks },
    hiddenFromOthers: false,
  });
}

export function answerAttackers(s0: GameState, ev: GameEvent[], d: Decision, choice: Choice, then: Then): GameState | string {
  if (!("attacks" in choice)) return "declare attackers: send { attacks: [...] } (an empty list attacks with nothing)";
  const attacks = choice.attacks;
  const ids = attacks.map((a) => a.attacker);
  if (new Set(ids).size !== ids.length) return "a creature can attack only once";
  const legal = new Set(attackCandidates(s0));
  const targets = new Set(attackTargets(s0).map(refKey));
  for (const a of attacks) {
    if (!legal.has(a.attacker)) return `that creature can't attack (it must be an untapped creature you control that has been there since the turn began, or has haste, and doesn't have defender: ${RULES.declareAttackers})`;
    if (!a.target || !targets.has(refKey(a.target))) return "a creature can attack only an opponent or a planeswalker an opponent controls";
    // 508.1c (engine 0.24.0): "can't attack you", "can't attack its owner", "can't attack a player it has already attacked this turn"
    const why = attackTargetForbidden(s0, a.attacker, a.target);
    if (why) return why;
  }
  // 701.43d (engine 0.23.0): "you may exert this creature as it attacks": only one with that ability, if it allows it now
  for (const a of attacks) if (a.exert && !canExertAsAttacks(s0, a.attacker)) return `${chars(s0, a.attacker).name} can't be exerted as it attacks (701.43d)`;
  // engine 0.18.0 (508.1c): "no more than N creatures can attack [you] each combat"
  const over = attackCountRefusal(s0, attacks);
  if (over) return over;
  // 508.1d: obey as many requirements as possible. An attack that costs something (508.1g) never has to be
  // made, so a target that would cost mana counts as one the creature can't attack.
  const refs = attackTargets(s0);
  const limits = attackLimits(s0);
  const required = attackRequirements(s0, [...legal]);
  // a count limit can make a requirement impossible: then as many required creatures as the limit allows attack
  const requiredAttacking = attacks.filter((a) => required.has(a.attacker)).length;
  const atLimit = (r: Ref) => "p" in r && limits.perPlayer.has(r.p) && attacks.filter((a) => "p" in a.target && a.target.p === r.p).length >= limits.perPlayer.get(r.p)!;
  const untaxed = (id: ObjectId) => refs.filter((r) => !attackTax(s0, [{ attacker: id, target: r }]) && !atLimit(r) && !attackTargetForbidden(s0, id, r));
  for (const [id, avoid] of required) {
    const a = attacks.find((x) => x.attacker === id);
    const name = chars(s0, id).name;
    if (!a) {
      if (!untaxed(id).length) continue;
      if (Number.isFinite(limits.total) && attacks.length >= limits.total && requiredAttacking >= Math.min(limits.total, required.size)) continue;
      return `${name} attacks each combat if able (${RULES.attackRequirement})`;
    }
    // 701.15b: a goaded creature attacks a player other than the goading player if able
    if (avoid.includes(defenderSeat(s0, a.target)) && untaxed(id).some((r) => !avoid.includes(defenderSeat(s0, r)))) return `${name} is goaded: it attacks a player other than the one who goaded it, if able (701.15b)`;
  }
  // engine 0.26.0 (508.1d): "attacks that player this turn if able" (encore, 702.141a)
  for (const [id, p] of attackPlayerRequirements(s0, [...legal])) {
    const a = attacks.find((x) => x.attacker === id);
    if (a && !("p" in a.target && a.target.p === p) && untaxed(id).some((r) => "p" in r && r.p === p)) return `${chars(s0, id).name} attacks player ${p + 1} this turn if able (508.1d)`;
  }
  let s: GameState = { ...s0, pendingDecision: null };
  // 508.1g-i: the total attack cost is locked in, then paid (mana from the pool first, then auto-pay; each
  // Phyrexian symbol with mana if possible, else 2 life). A declaration whose cost can't be paid is illegal (508.1i, 734).
  const tax = attackTax(s0, attacks);
  if (tax) {
    const paid = payAttackTax(s, ev, s0.turn.activeSeat, tax);
    if (!paid) return `attacking that way costs ${tax}, and you can't pay it (508.1g)`;
    s = paid;
  }
  for (const a of attacks) {
    // 508.1f, 702.20b: attacking taps the creature unless it has vigilance.
    if (!hasKeyword(s, a.attacker, "vigilance")) s = setTapped(s, ev, a.attacker, true);
    ev.push({ type: "attack", object: a.attacker, target: a.target });
  }
  // 701.43d (engine 0.23.0): exerted as it attacks (after it became tapped, 508.1f)
  for (const a of attacks) if (a.exert) s = exertObject(s, ev, s0.turn.activeSeat, a.attacker);
  // 508.3d (engine 0.18.0): "whenever [a player] attacks" and "whenever [a player] attacks [a player]"
  if (attacks.length) {
    const seat = s0.turn.activeSeat;
    ev.push({ type: "attacksDeclared", seat, defender: null, objects: attacks.map((a) => a.attacker) });
    const direct = [...new Set(attacks.flatMap((a) => ("p" in a.target ? [a.target.p] : [])))];
    for (const p of direct) ev.push({ type: "attacksDeclared", seat, defender: p, objects: attacks.filter((a) => "p" in a.target && a.target.p === p).map((a) => a.attacker) });
  }
  s = withCombat(s, { attackers: attacks.map((a) => ({ id: a.attacker, target: a.target })) });
  s = { ...s, turn: { ...s.turn, attackersDeclared: attacks.length > 0 } };
  void d;
  return then(s);
}

/** 701.43d (engine 0.23.0): does this creature have "you may exert it as it attacks", and may it be exerted now? */
export function canExertAsAttacks(s: GameState, id: ObjectId): boolean {
  const k = chars(s, id).keywords.find((x) => x.keyword === "exert");
  if (!k) return false;
  return k.if === undefined || test(s, { controller: chars(s, id).controller, self: id, vars: {}, x: 0, castWith: [] }, k.if as Json);
}

/** 508.1h-i: pays an attack cost, with as few Phyrexian symbols paid in life as possible (107.4f). */
function payAttackTax(s: GameState, ev: GameEvent[], seat: Seat, cost: string): GameState | null {
  const n = phyrexianCount(cost);
  for (let k = 0; k <= n; k++) {
    if (2 * k > s.seats[seat].life) break;
    const local: GameEvent[] = [];
    const mana = withPhyrexianLife(cost, k);
    const paid = payCostNow(s, local, seat, k ? [...(mana ? [mana] : []), { payLife: 2 * k }] : mana);
    if (paid) {
      ev.push(...local);
      return paid;
    }
  }
  return null;
}

// ---------------------------------------------------------------- declaring blockers (509.1, 802.4)

/** The seat being attacked by this attack: the player, the planeswalker's controller, or the battle's protector (310.9c). */
const defenderOf = attackedSeat;

/** Can this creature block that attacker? (702.9b flying and 702.17b reach, 702.16f protection, 509.1b restrictions.) */
export function canBlock(s: GameState, blocker: ObjectId, attacker: ObjectId): boolean {
  const a = chars(s, attacker);
  const b = chars(s, blocker);
  const has = (k: string) => b.keywords.some((x) => x.keyword === k);
  if (a.keywords.some((x) => x.keyword === "flying") && !has("flying") && !has("reach")) return false;
  // 702.147a (engine 0.21.0): decayed: "This creature can't block."
  if (has("decayed")) return false;
  if (protectedFrom(a.keywords, b.colors, { s, id: blocker, holder: a.controller })) return false;
  // engine 0.15.0: evasion keywords. 702.36b fear: only artifact and/or black creatures block it; 702.13b
  // intimidate: only artifact creatures and creatures that share a color with it; 702.28b, 702.28c shadow: only
  // creatures with shadow block it, and a creature with shadow blocks only creatures with shadow; 702.118b
  // skulk: no creature with greater power blocks it.
  const aHas = (k: string) => a.keywords.some((x) => x.keyword === k);
  if (aHas("fear") && !b.types.includes("Artifact") && !b.colors.includes("B")) return false;
  if (aHas("intimidate") && !b.types.includes("Artifact") && !b.colors.some((col) => a.colors.includes(col))) return false;
  if (aHas("shadow") !== has("shadow")) return false;
  if (aHas("skulk") && (b.power ?? 0) > (a.power ?? 0)) return false;
  // 702.14c: landwalk: unblockable while the defending player (the blocker's controller) controls a land of that kind
  for (const k of a.keywords) {
    if (k.keyword !== "landwalk") continue;
    const ctx = { controller: b.controller, self: attacker, vars: {}, x: 0, castWith: [] };
    const sel = { ...((k as { of?: object }).of ?? {}), type: "land", controller: "you" };
    if (selectAll(s, ctx, sel).length) return false;
  }
  // 509.1b: "can't block", "can't be blocked" and "can't block creatures you control" from rule effects
  return blockAllowed(s, blocker, attacker);
}

function blockOptionsFor(s: GameState, seat: Seat): { blocker: ObjectId; attackers: ObjectId[] }[] {
  const c = combatOf(s);
  const attacking = c.attackers.filter((a) => inPlayCreature(s, a.id) && defenderOf(s, a.target) === seat).map((a) => a.id);
  if (attacking.length === 0) return [];
  const out: { blocker: ObjectId; attackers: ObjectId[] }[] = [];
  for (const id of s.zones.battlefield) {
    const o = obj(s, id);
    if (chars(s, id).controller !== seat || o.status.tapped || !chars(s, id).types.includes("Creature")) continue;
    if (chars(s, id).types.includes("Battle")) continue; // 509.1a (engine 0.32.0): a battle can't block
    const can = attacking.filter((a) => canBlock(s, id, a));
    if (can.length) out.push({ blocker: id, attackers: can });
  }
  return out;
}

/** The declare blockers step begins: each defending player, in APNAP order, declares (802.4). */
export function beginDeclareBlockers(s: GameState, ev: GameEvent[], then: Then): GameState {
  const c = combatOf(s);
  const attacked = new Set(c.attackers.filter((a) => inPlayCreature(s, a.id)).map((a) => defenderOf(s, a.target)));
  const toBlock = apnap(s).filter((p) => p !== s.turn.activeSeat && attacked.has(p));
  return nextBlocker(withCombat(s, { toBlock }), ev, then);
}

function nextBlocker(s0: GameState, ev: GameEvent[], then: Then): GameState {
  let s = s0;
  for (;;) {
    const c = combatOf(s);
    const [seat, ...rest] = (c.toBlock ?? []).filter((p) => !s.seats[p].lost);
    if (seat === undefined) break;
    const options = blockOptionsFor(s, seat);
    if (options.length === 0) {
      s = withCombat(s, { toBlock: rest });
      continue;
    }
    const attackers = [...new Set(options.flatMap((o) => o.attackers))];
    return ask(s, {
      seat,
      kind: "declareBlockers",
      prompt: "Declare blockers",
      options: [],
      candidates: options.map((o) => o.blocker),
      refs: attackers.map((o) => ({ o })),
      blockOptions: options,
      needsTwo: attackers.filter((a) => hasKeyword(s, a, "menace")),
      default: { blocks: [] },
      hiddenFromOthers: false,
    });
  }
  // 509.1h: attackers with blockers are blocked; the rest are unblocked.
  const c = combatOf(s);
  const blocked = c.attackers.filter((a) => c.blockers.some((b) => b.attacker === a.id)).map((a) => a.id);
  // engine 0.24.0: "whenever [it] becomes blocked" (509.3c) and "attacks and isn't blocked" (509.3g) read these
  for (const a of c.attackers) if (inPlayCreature(s, a.id)) ev.push({ type: "blockStatus", object: a.id, blocked: blocked.includes(a.id), defender: defenderOf(s, a.target) });
  return then(withCombat(s, { toBlock: [], blocked }));
}

export function answerBlockers(s0: GameState, ev: GameEvent[], d: Decision, choice: Choice, then: Then): GameState | string {
  if (!("blocks" in choice)) return "declare blockers: send { blocks: [...] } (an empty list blocks with nothing)";
  const blocks = choice.blocks;
  const ids = blocks.map((b) => b.blocker);
  // 509.1a: each blocker blocks one attacker, unless an effect lets it block more (engine 0.27.0, Brave the Sands)
  if (new Set(blocks.map((b) => `${b.blocker}:${b.attacker}`)).size !== blocks.length) return "a creature can block each attacker only once";
  for (const id of new Set(ids)) {
    const allowed = blocksAllowed(s0, id);
    if (ids.filter((x) => x === id).length > allowed) return allowed === 1 ? "a creature can block only one attacker" : `that creature can block at most ${allowed} attackers (509.1a)`;
  }
  const options = d.blockOptions ?? [];
  for (const b of blocks) {
    const row = options.find((o) => o.blocker === b.blocker);
    if (!row) {
      const o = maybeObj(s0, b.blocker);
      const could = !!o && o.zone === "battlefield" && chars(s0, b.blocker).controller === d.seat && !o.status.tapped && chars(s0, b.blocker).types.includes("Creature");
      return could
        ? `that creature can't block any creature attacking you (flying needs flying or reach to block, ${RULES.flying}; protection, ${RULES.protectionBlock})`
        : "that creature can't block (it must be an untapped creature you control)";
    }
    if (!row.attackers.includes(b.attacker)) return `that creature can't block that attacker (flying needs flying or reach to block, ${RULES.flying}; protection, ${RULES.protectionBlock})`;
  }
  for (const a of d.needsTwo ?? []) {
    const n = blocks.filter((b) => b.attacker === a).length;
    if (n === 1) return `a creature with menace can't be blocked except by two or more creatures (${RULES.menace})`;
  }
  // 509.1b (engine 0.34.0): block count limits on an attacker
  for (const a of new Set(blocks.map((b) => b.attacker))) {
    const n = blocks.filter((b) => b.attacker === a).length + combatOf(s0).blockers.filter((b) => b.attacker === a).length;
    const lim = blockLimitOf(s0, a);
    if (n > lim.max) return `that creature can't be blocked by more than ${lim.max} creature${lim.max === 1 ? "" : "s"} (509.1b)`;
    if (n < lim.min) return `that creature can't be blocked except by ${lim.min} or more creatures (509.1b)`;
  }
  // engine 0.18.0 (509.1b): "no more than one creature can block each combat" counts blockers already declared
  const already = new Set(combatOf(s0).blockers.map((b) => b.id)).size;
  const room = blockersLeft(s0, already);
  if (new Set(ids).size > room) return `no more than ${already + room} creature${already + room === 1 ? "" : "s"} can block each combat (509.1b)`;
  let s: GameState = { ...s0, pendingDecision: null };
  for (const b of blocks) ev.push({ type: "block", object: b.blocker, attacker: b.attacker });
  const c = combatOf(s);
  s = withCombat(s, { blockers: [...c.blockers, ...blocks.map((b) => ({ id: b.blocker, attacker: b.attacker }))], toBlock: (c.toBlock ?? []).filter((p) => p !== d.seat) });
  return nextBlocker(s, ev, then);
}

// ---------------------------------------------------------------- combat damage (510)

const strikes = (s: GameState, id: ObjectId) => hasKeyword(s, id, "first strike") || hasKeyword(s, id, "double strike");

function liveAttackers(s: GameState) {
  return combatOf(s).attackers.filter((a) => inPlayCreature(s, a.id));
}

/** 510.1d (engine 0.27.0): the attackers a blocker is blocking that are still in combat. */
function blockedBy(s: GameState, blocker: ObjectId): ObjectId[] {
  return combatOf(s)
    .blockers.filter((b) => b.id === blocker && inPlayCreature(s, b.attacker))
    .map((b) => b.attacker);
}

function blockersOf(s: GameState, attacker: ObjectId): ObjectId[] {
  return combatOf(s)
    .blockers.filter((b) => b.attacker === attacker && inPlayCreature(s, b.id))
    .map((b) => b.id);
}

/** Does this creature assign combat damage in the current damage step? (510.4, 702.4b, 702.7b) */
function dealsNow(s: GameState, id: ObjectId): boolean {
  const c = combatOf(s);
  if (c.firstStrikers === null) return true;
  const first = c.firstStrikers.includes(id);
  return c.damageStep === 1 ? first : !first || hasKeyword(s, id, "double strike");
}

// 510.1a; engine 0.34.0: some creatures assign combat damage equal to their toughness instead (Doran)
const power = (s: GameState, id: ObjectId) => Math.max(0, (damageByToughness(s, id) ? chars(s, id).toughness : chars(s, id).power) ?? 0);

/** 510.1b, 506.4c: the attack's target, if it can still be dealt damage (a battle still a battle, engine 0.32.0). */
function liveTarget(s: GameState, target: Ref): Ref | null {
  if ("p" in target) return s.seats[target.p].lost ? null : target; // 800.4e
  const o = maybeObj(s, target.o);
  if (!o || o.zone !== "battlefield") return null;
  const t = chars(s, target.o).types;
  return t.includes("Planeswalker") || t.includes("Battle") ? target : null;
}

/** Damage still needed for lethal (702.19b), counting damage already assigned this step; deathtouch makes 1 enough (702.2c). */
function lethalFor(s: GameState, source: ObjectId, blocker: ObjectId): number {
  const c = combatOf(s);
  const already = c.assigned.filter((x) => "o" in x.to && x.to.o === blocker).reduce((n, x) => n + x.amount, 0);
  const need = Math.max(0, (chars(s, blocker).toughness ?? 0) - obj(s, blocker).damage - already);
  return hasKeyword(s, source, "deathtouch") ? Math.min(need, 1) : need;
}

/**
 * Who an attacker may assign damage to, if its controller has a choice to make (510.1c, 702.19b). engine 0.32.0:
 * `unblocked`: it may assign its combat damage as though it weren't blocked (Zilortha), all of it to what it attacks.
 */
function choiceFor(s: GameState, attacker: { id: ObjectId; target: Ref }): { refs: Ref[]; trample: boolean; unblocked: boolean } | null {
  if (!combatOf(s).blocked.includes(attacker.id)) return null;
  const blockers = blockersOf(s, attacker.id);
  const trample = hasKeyword(s, attacker.id, "trample");
  const unblocked = blockers.length > 0 && assignsAsUnblocked(s, attacker.id);
  const target = trample || unblocked ? liveTarget(s, attacker.target) : null;
  const refs: Ref[] = [...blockers.map((o) => ({ o })), ...(target ? [target] : [])];
  if (refs.length < 2) return null;
  return { refs, trample: trample && !!target, unblocked: unblocked && !!target };
}

/** A combat damage step begins (510.1): work out who deals damage, then ask for each choice. */
export function beginCombatDamage(s0: GameState, ev: GameEvent[], then: Then): GameState {
  let s = s0;
  const c = combatOf(s);
  if (c.damageStep === 0) {
    const all = [...liveAttackers(s).map((a) => a.id), ...c.blockers.filter((b) => inPlayCreature(s, b.id)).map((b) => b.id)];
    const first = all.filter((id) => strikes(s, id));
    s = withCombat(s, first.length ? { firstStrikers: first, damageStep: 1 } : { firstStrikers: null, damageStep: 2 });
  }
  const toAssign = s.seats[s.turn.activeSeat].lost ? [] : liveAttackers(s).filter((a) => dealsNow(s, a.id) && power(s, a.id) > 0 && choiceFor(s, a)).map((a) => a.id);
  // 510.1d (engine 0.27.0): a creature blocking two or more attackers divides its damage as its controller chooses
  for (const id of new Set(combatOf(s).blockers.map((b) => b.id))) {
    if (inPlayCreature(s, id) && dealsNow(s, id) && power(s, id) > 0 && blockedBy(s, id).length > 1 && !s.seats[chars(s, id).controller].lost) toAssign.push(id);
  }
  return nextAssignment(withCombat(s, { assigned: [], toAssign }), ev, then);
}

/** True when there will be a regular damage step after this first-strike step (510.4). */
export const secondDamageStep = (s: GameState) => combatOf(s).damageStep === 1;

function nextAssignment(s: GameState, ev: GameEvent[], then: Then): GameState {
  const c = combatOf(s);
  const next = (c.toAssign ?? []).find((id) => inPlayCreature(s, id));
  if (next === undefined) return dealCombatDamage(s, ev, then);
  const attack = c.attackers.find((a) => a.id === next);
  if (!attack) return askBlockerAssignment(s, ev, then, next);
  const choice = choiceFor(s, attack);
  if (!choice) return nextAssignment(withCombat(s, { toAssign: (c.toAssign ?? []).filter((x) => x !== next) }), ev, then);
  const total = power(s, next);
  const toTarget = choice.trample || choice.unblocked; // the last recipient is what it attacks
  const lethal = choice.refs.map((r) => ("o" in r && !(toTarget && r === choice.refs[choice.refs.length - 1]) ? lethalFor(s, next, r.o) : 0));
  // Default: lethal damage to each blocker in order, the rest to the player (trample) or the first blocker.
  const amounts = lethal.map(() => 0);
  let left = total;
  lethal.forEach((n, i) => {
    const give = Math.min(n, left);
    amounts[i] += give;
    left -= give;
  });
  if (left > 0) amounts[choice.trample ? amounts.length - 1 : 0] += left;
  return ask(s, {
    seat: s.turn.activeSeat,
    kind: "assignCombatDamage",
    prompt: `Assign ${total} combat damage from ${chars(s, next).name}`,
    source: next,
    options: [],
    refs: choice.refs,
    total,
    lethal,
    trample: choice.trample,
    ...(choice.unblocked ? { asThoughUnblocked: true as const } : {}),
    default: { amounts },
    hiddenFromOthers: false,
  });
}

/** 510.1d (engine 0.27.0): a blocker's controller divides its damage among the attackers it blocks. */
function askBlockerAssignment(s: GameState, ev: GameEvent[], then: Then, id: ObjectId): GameState {
  const c = combatOf(s);
  const attackers = blockedBy(s, id);
  if (attackers.length < 2 || !inPlayCreature(s, id)) return nextAssignment(withCombat(s, { toAssign: (c.toAssign ?? []).filter((x) => x !== id) }), ev, then);
  const total = power(s, id);
  const lethal = attackers.map((a) => lethalFor(s, id, a));
  // Default: lethal damage to each attacker in order, the rest to the first one.
  const amounts = lethal.map(() => 0);
  let left = total;
  lethal.forEach((n, i) => {
    const give = Math.min(n, left);
    amounts[i] += give;
    left -= give;
  });
  if (left > 0) amounts[0] += left;
  return ask(s, {
    seat: chars(s, id).controller,
    kind: "assignCombatDamage",
    prompt: `Assign ${total} combat damage from ${chars(s, id).name}`,
    source: id,
    options: [],
    refs: attackers.map((o) => ({ o })),
    total,
    lethal,
    trample: false,
    default: { amounts },
    hiddenFromOthers: false,
  });
}

export function answerAssignment(s0: GameState, ev: GameEvent[], d: Decision, choice: Choice, then: Then): GameState | string {
  if (!("amounts" in choice)) return "assign damage: send { amounts: [...] }, one number for each choice";
  const a = choice.amounts;
  const refs = d.refs ?? [];
  if (a.length !== refs.length || a.some((n) => !Number.isInteger(n) || n < 0)) return "give a whole number, 0 or more, for each choice";
  if (a.reduce((x, y) => x + y, 0) !== d.total) return `the amounts must add up to ${d.total} (${RULES.assignDamage})`;
  // engine 0.32.0: "as though it weren't blocked": all of its damage to the player, planeswalker or battle it attacks
  const allToTarget = !!d.asThoughUnblocked && a[a.length - 1] === d.total;
  if (d.asThoughUnblocked && !d.trample && !allToTarget && a[a.length - 1] > 0)
    return `assign all ${d.total} damage to what it attacks (as though it weren't blocked), or divide it among its blockers only (${RULES.assignDamage})`;
  if (d.trample && !allToTarget && a[a.length - 1] > 0) {
    const lethal = d.lethal ?? [];
    if (a.slice(0, -1).some((n, i) => n < (lethal[i] ?? 0))) return `trample: each blocker must be assigned lethal damage before any goes to the player or planeswalker (${RULES.trample})`;
  }
  const source = d.source!;
  const c = combatOf(s0);
  const assigned = [...c.assigned, ...refs.map((to, i) => ({ source, to, amount: a[i] })).filter((x) => x.amount > 0)];
  const s = withCombat({ ...s0, pendingDecision: null }, { assigned, toAssign: (c.toAssign ?? []).filter((x) => x !== source) });
  return nextAssignment(s, ev, then);
}

/** 510.1-510.2: every remaining assignment is automatic; then all combat damage is dealt at once. */
function dealCombatDamage(s0: GameState, ev: GameEvent[], then: Then): GameState {
  let s = s0;
  const c = combatOf(s);
  const plan = [...c.assigned];
  const chose = new Set(plan.map((x) => x.source));
  for (const at of liveAttackers(s)) {
    if (chose.has(at.id) || !dealsNow(s, at.id)) continue;
    const n = power(s, at.id);
    if (n === 0) continue;
    if (!c.blocked.includes(at.id)) {
      const t = liveTarget(s, at.target);
      if (t) plan.push({ source: at.id, to: t, amount: n });
      continue;
    }
    const blockers = blockersOf(s, at.id);
    if (blockers.length === 1) plan.push({ source: at.id, to: { o: blockers[0] }, amount: n });
    else if (blockers.length === 0 && (hasKeyword(s, at.id, "trample") || assignsAsUnblocked(s, at.id))) {
      // 702.19d: blocked, but nothing is blocking it now: all of it goes to the player or planeswalker.
      // engine 0.32.0: one that may assign its damage as though it weren't blocked does so too (it would otherwise deal none).
      const t = liveTarget(s, at.target);
      if (t) plan.push({ source: at.id, to: t, amount: n });
    }
  }
  // 510.1d: each blocker deals its damage to the attacker it blocks; one blocking several divided it above
  for (const id of new Set(c.blockers.map((b) => b.id))) {
    if (chose.has(id) || !inPlayCreature(s, id) || !dealsNow(s, id)) continue;
    const at = blockedBy(s, id);
    const n = power(s, id);
    if (n > 0 && at.length) plan.push({ source: id, to: { o: at[0] }, amount: n });
  }
  // 510.2: dealt simultaneously; no state-based actions until all of it is dealt.
  for (const x of plan) [s] = dealDamage(s, ev, x.source, x.to, x.amount, { combat: true });
  return then(withCombat(s, { assigned: [], toAssign: null }));
}

/** Rejoins the combat procedure after a player left mid-declaration (800.4a): asks whoever is next. */
export function resumeCombat(s: GameState, ev: GameEvent[], then: Then): GameState | null {
  const c = s.combat;
  if (!c) return null;
  if (s.turn.step === "declareAttackers" && c.attackers.length === 0 && !s.turn.attackersDeclared && s.priority.seat === null) return then(s);
  if (s.turn.step === "declareBlockers" && c.toBlock && c.toBlock.length) return nextBlocker(s, ev, then);
  if (s.turn.step === "combatDamage" && c.toAssign) return nextAssignment(s, ev, then);
  return null;
}
