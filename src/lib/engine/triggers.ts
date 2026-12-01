// Triggered abilities (603): watching events and noting what triggered.
//
// The engine pushes events as things happen. Every so often (after each step of a resolution, between
// state-based action passes, as a step begins, before a player would get priority) `flushTriggers` reads
// the events it hasn't read yet and matches them against every triggered ability that could see them.
// What triggered waits in `state.pendingTriggers` until the next time a player would receive priority,
// when `trigger-stack.ts` puts it on the stack (603.3).
//
// Leaves-the-battlefield abilities look back in time (603.10a): for an event that took something off the
// battlefield, the abilities checked are those of the permanents as they were just before, including the
// ones that left. `state.lastKnown` keeps each permanent as it last was on the battlefield for that.
/* eslint-disable @typescript-eslint/no-explicit-any -- scripts are checked by validate.ts before they get here */

import { chars, rulesInForce } from "./chars";
import { objectTriggers, triggeredAbilitiesOf, type TriggerDef } from "./lang/abilities";
import { chosenOf, matches, numberOf, seatOf, test, zoneIn, type EvalCtx } from "./lang/eval";
import { tokenFits } from "./lang/tokens";
import type { Json, JsonObject, Ref, Val } from "./lang/script-types";
import { pmapGet, pmapSet } from "./pmap";
import { ruleCovers } from "./restrictions";
import { castWords, maybeObj } from "./state";
import { noteTurnEvents } from "./turn-memory";
import type { CastRecord, DelayedTrigger, GameEvent, GameObject, GameState, ManaType, ObjectId, PendingTrigger, Seat } from "./types";

/** Events already matched against triggers. Each event object is read once, wherever it was pushed. */
const scanned = new WeakSet<GameEvent>();

/**
 * Marks events as already read, so they trigger nothing: a change made by hand with "Don't apply card
 * effects" ticked (PR 5, manual.ts). The events still go to the log and the seat views.
 */
export function ignoreForTriggers(events: GameEvent[]): void {
  for (const e of events) scanned.add(e);
}

/** Event types a trigger can watch. Anything else (priority, mana emptied...) is skipped at once. */
const WATCHED = new Set<GameEvent["type"]>([
  "zoneChange",
  "landPlayed", // engine 0.17.0: playsLand (305.1)
  "tokenCreated",
  "cast",
  "copied", // 707.10: "whenever you cast or copy" (orCopy)
  "draw",
  "discard",
  "stepBegin",
  "attack",
  "attacksDeclared", // engine 0.18.0: playerAttacks (508.3d)
  "block",
  "lifeGain",
  "lifeLoss",
  "damage",
  "counters",
  "levelUp",
  "targeted",
  "targetedPlayer",
  "searched",
  "sacrificed",
  "cycled",
  "tap",
  "untap", // engine 0.15.0: becomesUntapped
  "tappedForMana", // engine 0.20.0: tapForMana abilities that use the stack (605.1b)
  "activate", // engine 0.19.0: activates (602.2)
  "exerted", // engine 0.23.0: exerted (701.43)
  "ringTempts", // engine 0.23.0: ringTempts, ringBearerChosen (701.54)
  "blockStatus", // engine 0.24.0: becomesBlocked (509.3c), unblocked (509.3g)
  "countered", // engine 0.24.0: countersSpell (701.6a)
  "crime", // engine 0.25.0: commitsCrime (700.13)
  "becameMonarch", // engine 0.25.0: becomesMonarch (726)
  "tookInitiative", // engine 0.36.0: takesInitiative (727)
  "roomEntered", // engine 0.36.0: entersRoom (309.4c)
  "dungeonCompleted", // engine 0.36.0: completesDungeon (309.7)
  "exploited", // engine 0.33.0: exploits (702.110b)
  "unlocked", // engine 0.31.0: unlocksDoor (709.5h)
  "keywordAction", // engine 0.34.0: scries, surveils, mills, proliferates, flipsCoin
  "dieRolled", // engine 0.34.0: rollsDie (706)
  "designated", // engine 0.35.0: becomes monstrous, suspected, saddled
  "turnedFaceUp", // engine 0.37.0: turnedFaceUp (708.8)
  "transformed", // engine 0.37.0: transformsInto (701.28)
  "lose", // engine 0.37.0: losesGame (104.3)
]);

/**
 * engine 0.36.0 (603.2): is this the first event this turn that matches the pattern? "perPlayer" / "perObject" count
 * only earlier events about the same player / object. Earlier events are matched against the state as it is now.
 */
function firstThisTurn(s: GameState, ctx: EvalCtx, when: JsonObject, e: GameEvent, before: GameEvent[]): boolean {
  const mode = when.firstTimeEachTurn;
  const subject = (x: GameEvent): string => {
    const r = x as unknown as Record<string, unknown>;
    if (mode === "perPlayer") return String(r.seat ?? (r.to && typeof r.to === "object" && "p" in (r.to as object) ? (r.to as { p: number }).p : ""));
    return String(r.object ?? r.newId ?? r.target ?? (r.to && typeof r.to === "object" && "o" in (r.to as object) ? (r.to as { o: number }).o : ""));
  };
  const same = (x: GameEvent) => mode === true || subject(x) === subject(e);
  // an earlier event's objects may have left since (a spell that resolved): read them as they last were (608.2h)
  const asThen = (x: GameEvent): GameState => {
    const r = x as unknown as Record<string, unknown>;
    let objects = s.objects;
    for (const k of ["object", "target", "spell", "source"]) {
      const id = r[k];
      if (typeof id !== "number" || pmapGet(objects, id)) continue;
      const lki = pmapGet(s.lastKnown, id) ?? (s.lastKnownSpells ? pmapGet(s.lastKnownSpells, id) : undefined);
      if (lki) objects = pmapSet(objects, id, lki);
    }
    return objects === s.objects ? s : { ...s, objects };
  };
  return !before.some((x) => {
    if (x.type !== e.type || !same(x)) return false;
    const sx = asThen(x);
    return matchEvent(sx, sx, ctx, when, x) !== null;
  });
}

/** 603.10a: events that took something off the battlefield, whose triggers look back in time. */
// engine 0.33.0: "exploits" looks back too, so a creature that exploited itself still triggers (702.110b)
const leavesField = (e: GameEvent): boolean => (e.type === "zoneChange" && e.from === "battlefield") || e.type === "sacrificed" || e.type === "exploited";

/** What one event showed a trigger: the values its `as:` can bind, and objects that moved (old id -> new id). */
type Seen = { bind: Record<string, Val>; moved: Record<number, number>; key: string; ev?: GameEvent };

/**
 * Reads the events not read yet and notes every triggered ability they trigger (603.2), in the order
 * they triggered. Returns the same state when nothing triggered.
 */
export function flushTriggers(sIn: GameState, ev: GameEvent[]): GameState {
  const fresh: GameEvent[] = [];
  for (const e of ev) {
    if (scanned.has(e)) continue;
    scanned.add(e);
    if (WATCHED.has(e.type)) fresh.push(e);
  }
  if (fresh.length === 0 || sIn.over) return sIn;
  // engine 0.36.0: the events of this turn before this batch, for "for the first time each turn"
  const earlier = sIn.turnMemory.events ?? [];
  // Engine 0.14.0: what happened this turn (life gained, attackers, deaths ...), before triggers read it.
  const s0 = noteTurnEvents(sIn, fresh);

  // 603.10a: the permanents that left in these events, put back as they were, for looking back in time.
  const left = fresh.filter((e): e is Extract<GameEvent, { type: "zoneChange" }> => e.type === "zoneChange" && e.from === "battlefield").map((e) => e.oldId);
  // engine 0.33.0 (702.110b): an exploiter that sacrificed itself looks back as it last was
  for (const e of fresh) if (e.type === "exploited" && !maybeObj(s0, e.source)) left.push(e.source);
  const look = left.length ? lookBack(s0, left) : s0;

  const found: Omit<PendingTrigger, "id">[] = [];
  // 603.2h: abilities that trigger only once each turn, and the ones that did in this batch
  const once: string[] = [];
  // Printed triggered abilities, source by source in a stable order (battlefield, then the other zones).
  for (const holder of holders(look, s0)) {
    for (const t of holder.triggers) {
      if (isManaTrigger(t)) continue; // 605.1b: run at once by tapForManaTriggers, never put on the stack
      // An emblem's abilities work in the command zone (114.4), whatever zone the ability names.
      if (t.zone !== holder.zone && !(holder.zone === "command" && holder.o.def.layout === "emblem")) continue;
      const hits: Seen[] = [];
      for (const e of fresh) {
        // A look-back state only for events that took something off the battlefield (603.10a); otherwise
        // the ability must exist after the event (603.6a, 603.10).
        const leaving = leavesField(e);
        if (!leaving && holder.past) continue;
        const sx = leaving ? look : s0;
        const ctx = ctxFor(sx, holder.o);
        const seen = matchEvent(s0, sx, ctx, t.when, e);
        if (seen && holder.zone === "battlefield" && entering(e) && enteringSilenced(sx, chars(sx, holder.o.id).controller)) continue;
        // engine 0.36.0 (603.2): "for the first time each turn": no earlier event this turn (or earlier in this batch)
        // matched, whether or not this ability existed then (Rielle, Gourmand's Talent, Kira)
        if (seen && t.when.firstTimeEachTurn !== undefined && !firstThisTurn(s0, ctx, t.when, e, [...earlier, ...fresh.slice(0, fresh.indexOf(e))])) continue;
        if (seen) hits.push({ ...seen, ev: e });
        // engine 0.24.0: "whenever a +1/+1 counter is put on [it]" (each: true) triggers once for each counter
        if (seen && t.when.each === true && e.type === "counters") for (let i = 1; i < e.amount; i++) hits.push({ ...seen, key: `${seen.key}#${i}`, ev: e });
      }
      for (const hit of group(t.when, hits)) {
        const key = t.oncePerTurn ? `t:${holder.o.id}:${t.face}:${t.index}${t.part ? `:${t.part}` : ""}` : "";
        if (key && (s0.turnMemory.activated.includes(key) || once.includes(key))) continue;
        const p = pending(s0, look, holder.o, t, hit, fresh);
        if (p) found.push(p);
        if (p && key) once.push(key);
        // 603.2d: "that ability triggers an additional time" (Panharmonicon, Teysa Karlov): once more for each such effect
        if (p) for (let n = additionalTimes(s0, look, holder, hit); n > 0; n--) found.push(p);
      }
    }
  }
  // Delayed triggered abilities (603.7): each triggers once, the first time its event happens (603.7c).
  // Engine 0.15.0: one made with `thisTurn` ("whenever a creature dies this turn") triggers each time until the
  // turn ends, and is then gone.
  const gone = (d: DelayedTrigger) => !!d.forever && maybeObj(s0, d.source)?.zone !== "exile"; // engine 0.34.0: paradigm
  let delayed = s0.delayedTriggers.filter((d) => (d.thisTurn === undefined || d.thisTurn === s0.turn.number) && !gone(d));
  for (const d of s0.delayedTriggers) {
    if ((d.thisTurn !== undefined && d.thisTurn !== s0.turn.number) || gone(d)) continue;
    const ctx: EvalCtx = { controller: d.controller, self: d.source, vars: d.vars, x: 0, castWith: [], moved: d.moved };
    const hits: Seen[] = [];
    for (const e of fresh) {
      const seen = matchEvent(s0, leavesField(e) ? look : s0, ctx, d.when, e);
      if (seen) hits.push(seen);
    }
    const all = group(d.when, hits);
    if (!all.length) continue;
    // engine 0.33.0: `once` with thisTurn ("when you next cast an instant or sorcery spell this turn"): the first time only
    if ((d.thisTurn !== undefined && !d.once) || d.forever) {
      for (const hit of all) found.push(fromDelayed(s0, d, hit));
      continue;
    }
    delayed = delayed.filter((x) => x.id !== d.id);
    found.push(fromDelayed(s0, d, all[0]));
  }
  if (found.length === 0 && delayed.length === s0.delayedTriggers.length) return s0;
  let next = s0.nextTimestamp;
  const added: PendingTrigger[] = found.map((p) => ({ ...p, id: next++ }));
  const turnMemory = once.length ? { ...s0.turnMemory, activated: [...s0.turnMemory.activated, ...once] } : s0.turnMemory;
  return { ...s0, nextTimestamp: next, pendingTriggers: [...s0.pendingTriggers, ...added], delayedTriggers: delayed, turnMemory };
}

/**
 * 603.8 (engine 0.26.0): state triggers ("When Dark Depths has no ice counters on it, ..."): `when: { event: "state",
 * if: <condition> }`. Checked each time a player would get priority, like state-based actions. It triggers once each
 * time its condition is true, then not again until that ability has left the stack (resolved, countered or removed).
 */
export function stateTriggers(s: GameState): GameState {
  if (s.over) return s;
  const found: Omit<PendingTrigger, "id">[] = [];
  for (const id of s.zones.battlefield) {
    const o = pmapGet(s.objects, id)!;
    for (const t of objectTriggers(chars(s, id).abilities)) {
      if (t.when.event !== "state" || t.zone !== "battlefield") continue;
      const same = (x: { source: ObjectId; face: number; index: number }) => x.source === id && x.face === t.face && x.index === t.index;
      if (s.pendingTriggers.some(same)) continue;
      if (s.zones.stack.some((sid) => { const a = pmapGet(s.objects, sid)?.ability; return !!a?.trigger && same(a); })) continue;
      if (!test(s, ctxFor(s, o), t.when.if as Json)) continue;
      const p = pending(s, s, o, t, { bind: {}, moved: {}, key: `state${id}` }, []);
      if (p) found.push(p);
    }
  }
  if (!found.length) return s;
  let next = s.nextTimestamp;
  return { ...s, nextTimestamp: next + found.length, pendingTriggers: [...s.pendingTriggers, ...found.map((p) => ({ ...p, id: next++ }))] };
}

/**
 * 603.2d: how many effects make this triggered ability trigger an additional time. Each is a rule change
 * { triggerAgain: true | { when, source } } of a permanent (or emblem) whose controller controls the
 * ability's source, a permanent: `when` is the event that must have caused it (an artifact or creature
 * entering, a creature dying), `source` what the ability's source must be (a legendary creature). Effects
 * are read as the event happened, looking back for permanents that left at the same time (Teysa, 603.10a).
 */
function additionalTimes(now: GameState, look: GameState, holder: Holder, hit: Seen): number {
  if (holder.zone !== "battlefield") return 0;
  const rules = rulesInForce(look).filter((r) => r.rule.triggerAgain !== undefined && r.rule.triggerAgain !== false);
  if (!rules.length) return 0;
  const src = holder.o.id;
  const controller = chars(look, src).controller;
  let n = 0;
  for (const r of rules) {
    if (r.controller !== controller) continue;
    const spec = r.rule.triggerAgain === true ? {} : (r.rule.triggerAgain as JsonObject);
    const ctx: EvalCtx = { controller: r.controller, self: r.source, vars: {}, x: 0, castWith: [] };
    if (spec.source !== undefined && !matches(look, ctx, { o: src }, spec.source)) continue;
    if (spec.when !== undefined) {
      const e = hit.ev;
      if (!e) continue;
      if (!matchEvent(now, leavesField(e) ? look : now, ctx, spec.when as JsonObject, e)) continue;
    }
    n++;
  }
  return n;
}

/** engine 0.20.0: a permanent entering the battlefield (moved there or created as a token). */
function entering(e: GameEvent): boolean {
  return (e.type === "zoneChange" && e.to === "battlefield") || e.type === "tokenCreated";
}

/**
 * engine 0.20.0: "Permanents entering don't cause abilities of permanents your opponents control to trigger"
 * (Elesh Norn, Mother of Machines, Torpor Orb): rule noEnterTriggers: <players whose permanents are silenced>.
 */
function enteringSilenced(s: GameState, seat: Seat): boolean {
  return rulesInForce(s).some((r) => r.rule.noEnterTriggers !== undefined && ruleCovers(r.rule.noEnterTriggers, r.controller, seat));
}

/** The state with permanents that just left put back on the battlefield as they last were. */
function lookBack(s: GameState, ids: ObjectId[]): GameState {
  let objects = s.objects;
  const back: ObjectId[] = [];
  for (const id of ids) {
    const o = pmapGet(s.lastKnown, id);
    if (!o || pmapGet(objects, id)) continue;
    objects = pmapSet(objects, id, o);
    back.push(id);
  }
  if (!back.length) return s;
  return { ...s, objects, zones: { ...s.zones, battlefield: [...s.zones.battlefield, ...back] } };
}

/** A possible trigger source, with its triggered abilities after layers (as it was, for one that just left). */
type Holder = { o: GameObject; zone: string; past: boolean; triggers: TriggerDef[] };

/** Every object whose triggered abilities might see these events: on the battlefield (now or just before), and in other zones. */
function holders(look: GameState, now: GameState): Holder[] {
  const out: Holder[] = [];
  for (const id of look.zones.battlefield) {
    const o = pmapGet(look.objects, id)!;
    const past = !maybeObj(now, id);
    // 603.10a: one that just left had the abilities it had then (its last known characteristics).
    const triggers = objectTriggers((past ? pmapGet(now.lki, id) ?? chars(look, id) : chars(now, id)).abilities);
    if (!triggers.length) continue;
    out.push({ o, zone: "battlefield", past, triggers });
  }
  const z = now.zones;
  const other: [string, ObjectId[]][] = [
    ["stack", z.stack],
    ["command", z.command],
    ["exile", z.exile],
    ...now.seatOrder.flatMap((seat): [string, ObjectId[]][] => [
      ["graveyard", z.graveyard[seat] ?? []],
      ["hand", z.hand[seat] ?? []],
    ]),
  ];
  for (const [zone, ids] of other) {
    for (const id of ids) {
      const o = pmapGet(now.objects, id)!;
      // Off the battlefield only printed triggers matter here (granted ones work on the battlefield), so skip cards with
      // none; engine 0.27.0: except a spell on the stack, which can be given one ("has cascade", Wild-Magic Sorcerer)
      if (o.ability || (!triggeredAbilitiesOf(o.def).length && zone !== "stack" && !o.marks?.includes("suspend"))) continue;
      // An emblem's abilities work in the command zone (114.4).
      const triggers = objectTriggers(chars(now, id).abilities).filter((t) => t.zone === zone || (zone === "command" && o.def.layout === "emblem"));
      if (triggers.length) out.push({ o, zone, past: false, triggers });
    }
  }
  return out;
}

function ctxFor(s: GameState, o: GameObject): EvalCtx {
  const controller = o.zone === "battlefield" || o.zone === "stack" ? chars(s, o.id).controller : o.owner;
  // 107.3m, 702.74a: a permanent's triggers see how it was cast (its X, an evoke or kicker cost paid)
  const info = o.zone === "battlefield" && !o.ability ? o.castInfo : undefined;
  const castWith = castWords(info);
  // engine 0.37.0 (303.4): trigger patterns can name "enchanted" player (the player this Aura enchants)
  const vars: Record<string, Val> = o.attachedPlayer !== undefined ? { __enchanted: [{ p: o.attachedPlayer }] } : {};
  return { controller, self: o.id, vars, x: info?.x ?? 0, castWith };
}

// ---------------------------------------------------------------- matching one event (603.2)

const isRel = (v: unknown) => v === "you" || v === "opponent" || v === "notYou" || v === "any" || v === "each" || v === "enchanted";

function playerIs(ctx: EvalCtx, seat: Seat, rel: Json | undefined): boolean {
  if (rel === undefined || rel === "any" || rel === "each") return true;
  if (rel === "you") return seat === ctx.controller;
  if (rel === "opponent" || rel === "notYou") return seat !== ctx.controller;
  if (rel === "enchanted") return ((ctx.vars.__enchanted ?? []) as Ref[]).some((r) => "p" in r && r.p === seat);
  // engine 0.28.0: a player variable ("at the beginning of that player's next end step", The Eternal Wanderer)
  if (typeof rel === "string" && rel.startsWith("$")) {
    const v = ctx.vars[rel.slice(1)];
    return Array.isArray(v) && (v as Ref[]).some((r) => "p" in r && r.p === seat);
  }
  return false;
}

/** Does the object fit the pattern's object part? `self`, a `$variable`, or a selector. */
function objectIs(s: GameState, ctx: EvalCtx, id: ObjectId, spec: Json | undefined): boolean {
  if (spec === undefined) return true;
  if (spec === "self" || spec === "it") return id === ctx.self;
  if (typeof spec === "string" && spec.startsWith("$")) {
    const v = ctx.vars[spec.slice(1)];
    return Array.isArray(v) && (v as Ref[]).some((r) => "o" in r && (r.o === id || ctx.moved?.[r.o] === id));
  }
  if (typeof spec === "object" && !Array.isArray(spec)) return !!maybeObj(s, id) && matches(s, ctx, { o: id }, spec);
  return false;
}

function refIs(s: GameState, ctx: EvalCtx, r: Ref, spec: Json | undefined): boolean {
  if (spec === undefined) return true;
  // engine 0.15.0: a player variable ("deals combat damage to that player": Great Train Heist's chosen opponent)
  if ("p" in r && typeof spec === "string" && spec.startsWith("$")) return seatOf(s, ctx, spec) === r.p;
  if ("p" in r) return isRel(spec) ? playerIs(ctx, r.p, spec) : typeof spec === "object" && spec !== null && matches(s, ctx, r, spec);
  return objectIs(s, ctx, r.o, spec);
}

const seen = (bind: Record<string, Val>, key: string, moved: Record<number, number> = {}): Seen => ({ bind, moved, key });

/**
 * Whether one event matches a trigger's event pattern. `now` is the state after the event; `sx` is the
 * state the ability looks from (the look-back state for leaves-the-battlefield events, 603.10a).
 */
function matchEvent(now: GameState, sx: GameState, ctx: EvalCtx, when: JsonObject, e: GameEvent): Seen | null {
  const w = when as Record<string, any>;
  switch (w.event) {
    case "anyOf": {
      // engine 0.26.0 (603.2): "whenever A, B, or C": one ability with several trigger events. An event that
      // fits more than one of them triggers it once.
      // A part's own onlyIf (with its own as: bindings) is checked here, as the event happens.
      for (const sub of w.of as JsonObject[]) {
        const hit = matchEvent(now, sx, ctx, sub, e);
        if (hit && (sub.onlyIf === undefined || test(sx, { ...ctx, vars: { ...ctx.vars, ...bindings(sub, hit) } }, sub.onlyIf))) return hit;
      }
      return null;
    }
    case "zoneChange": {
      if (e.type !== "zoneChange") return null;
      // engine 0.24.0: from may be a list ("from your library and/or your graveyard"); owner: whose card it is
      if (w.from !== undefined && !zoneIn(e.from, w.from)) return null;
      if (w.to !== undefined && w.to !== e.to) return null;
      if (w.owner !== undefined && !playerIs(ctx, e.owner, w.owner)) return null;
      // 700.4 (engine 0.22.0): "without dying": any destination but this one
      if (w.notTo !== undefined && w.notTo === e.to) return null;
      const id = e.from === "battlefield" ? e.oldId : e.newId;
      const where = e.from === "battlefield" ? sx : now;
      if (!objectIs(where, ctx, id, w.object)) return null;
      return seen({ object: [{ o: e.oldId }], player: [{ p: e.owner }] }, `z${e.oldId}`, { [e.oldId]: e.newId });
    }
    case "enters": {
      const id = e.type === "zoneChange" && e.to === "battlefield" ? e.newId : e.type === "tokenCreated" ? e.object : null;
      if (id === null || !maybeObj(now, id)) return null;
      if (!objectIs(now, ctx, id, w.object)) return null;
      if (w.controller !== undefined && !playerIs(ctx, chars(now, id).controller, w.controller)) return null;
      return seen({ object: [{ o: id }], player: [{ p: chars(now, id).controller }] }, `e${id}`);
    }
    case "dies": {
      // 700.4: "dies" means put into a graveyard from the battlefield (a creature, unless it says otherwise).
      if (e.type !== "zoneChange" || e.from !== "battlefield" || e.to !== "graveyard") return null;
      const was = maybeObj(sx, e.oldId) ? chars(sx, e.oldId) : null;
      if (!was) return null;
      // Only a creature "dies" unless the pattern names other types ("whenever a permanent you control dies").
      const typed = typeof w.object === "object" && w.object !== null && "type" in w.object;
      if (!typed && w.object !== "self" && !was.types.includes("Creature")) return null;
      if (!objectIs(sx, ctx, e.oldId, w.object)) return null;
      return seen({ object: [{ o: e.oldId }], player: [{ p: was.controller }] }, `d${e.oldId}`, { [e.oldId]: e.newId });
    }
    case "sacrificed": {
      // 701.21a: "whenever you sacrifice a Treasure": the object as it last was on the battlefield.
      if (e.type !== "sacrificed") return null;
      if (!playerIs(ctx, e.seat, w.player)) return null;
      if (!maybeObj(sx, e.oldId) || !objectIs(sx, ctx, e.oldId, w.object)) return null;
      return seen({ object: [{ o: e.oldId }], player: [{ p: e.seat }] }, `sac${e.oldId}`, { [e.oldId]: e.newId });
    }
    case "cast": {
      // 702.104a (magecraft) and its like: "whenever you cast or copy ..." (`orCopy`) also sees a spell copied (707.10)
      if (e.type === "copied" && w.orCopy === true) {
        if (!playerIs(ctx, e.controller, w.by)) return null;
        if (!objectIs(now, ctx, e.object, { kind: "spell" }) || !objectIs(now, ctx, e.object, w.object)) return null;
        return seen({ spell: [{ o: e.object }], object: [{ o: e.object }], player: [{ p: e.controller }] }, `k${e.object}`);
      }
      if (e.type !== "cast") return null;
      if (!playerIs(ctx, e.seat, w.by)) return null;
      // "casts their second spell each turn"; engine 0.17.0: nthOf counts only spells of some card types ("first noncreature spell")
      if (w.nth !== undefined && (w.nthOf !== undefined ? nthAmong(now, e.seat, e.object, w.nthOf) : e.nth) !== w.nth) return null;
      // engine 0.17.0, 601.2a: "cast a spell from exile" / "from anywhere other than their hand" (a copy is never cast)
      if (w.from !== undefined && (!e.from || !zoneIn(e.from, w.from))) return null;
      if (!objectIs(now, ctx, e.object, w.object)) return null;
      return seen({ spell: [{ o: e.object }], object: [{ o: e.object }], player: [{ p: e.seat }] }, `c${e.object}`);
    }
    case "activates": {
      // 602.2 (engine 0.19.0): "whenever you activate an ability" / "whenever an ability of equipped creature is
      // activated". Mana abilities don't use the stack (605.3a) and never send this event; copies aren't activated.
      if (e.type !== "activate" || !playerIs(ctx, e.seat, w.player)) return null;
      if (w.source !== undefined && !objectIs(maybeObj(now, e.source) ? now : sx, ctx, e.source, w.source)) return null;
      return seen({ ability: [{ o: e.object }], object: [{ o: e.source }], player: [{ p: e.seat }] }, `ac${e.object}`);
    }
    case "playsLand": {
      // 305.1 (engine 0.17.0): a player plays a land (the special action), not a land put onto the battlefield
      if (e.type !== "landPlayed" || !playerIs(ctx, e.seat, w.player)) return null;
      if (!objectIs(now, ctx, e.object, w.object)) return null;
      return seen({ player: [{ p: e.seat }], object: [{ o: e.object }] }, `l${e.object}`);
    }
    case "cycled": {
      // 702.29c: "when you cycle this card": discarded to pay a cycling cost; it triggers from the zone the card went to
      if (e.type !== "cycled" || !playerIs(ctx, e.seat, w.player)) return null;
      if (!objectIs(now, ctx, e.object, w.object)) return null;
      return seen({ player: [{ p: e.seat }], object: [{ o: e.object }], x: e.x }, `y${e.object}`); // x: the X paid for the cycling cost
    }
    case "draw":
    case "discard": {
      if (e.type !== w.event) return null;
      const ev = e as Extract<GameEvent, { type: "draw" | "discard" }>;
      if (!playerIs(ctx, ev.seat, w.player)) return null;
      if (w.nth !== undefined && (ev.type !== "draw" || ev.nth !== w.nth)) return null; // 121.2: "draws their second card each turn"
      // engine 0.20.0: "draws a card except the first one they draw in each of their draw steps" (504.1)
      if (w.exceptFirstInDrawStep === true && (ev.type !== "draw" || ev.firstInDrawStep)) return null;
      // engine 0.16.0: "discards a permanent card": the discarded card as it is in the graveyard
      if (w.object !== undefined && !objectIs(now, ctx, ev.object, w.object)) return null;
      return seen({ player: [{ p: ev.seat }], object: [{ o: ev.object }] }, `${e.type}${ev.object}`);
    }
    case "beginStep": {
      // engine 0.16.0: step may be a list ("at the beginning of each of your main phases": ["main1", "main2"])
      if (e.type !== "stepBegin" || (Array.isArray(w.step) ? !w.step.includes(e.step) : e.step !== w.step)) return null;
      const active = now.turn.activeSeat;
      if (!playerIs(ctx, active, w.player ?? w.turnOf)) return null;
      // engine 0.25.0: "at the beginning of that turn's end step": only in the extra turn bound by extraTurn's `as`
      if (w.extraTurn !== undefined && now.turn.extraTag !== numberOf(now, ctx, w.extraTurn)) return null;
      // engine 0.34.0 (505.1): nth: 2 is "your second main phase" (or the second combat), not every one after it
      if (typeof w.nth === "number" && ((e.step === "beginCombat" ? now.turn.combats : now.turn.mains) ?? 0) !== w.nth) return null;
      return seen({ player: [{ p: active }] }, `s${now.turn.number}${e.step}${now.turn.mains ?? 0}`);
    }
    case "playerAttacks": {
      // 508.3d (engine 0.18.0): "whenever [a player] attacks" (no defender: once per declaration) or "attacks [a
      // player]" (defender: once for each player attacked directly by one or more creatures)
      if (e.type !== "attacksDeclared" || (w.defender === undefined) !== (e.defender === null)) return null;
      if (!playerIs(ctx, e.seat, w.player)) return null;
      // engine 0.30.0 (303.4): defender "enchanted": the player this Aura is attached to ("whenever enchanted player is attacked")
      if (e.defender !== null && (w.defender === "enchanted" ? (maybeObj(now, ctx.self) ?? maybeObj(sx, ctx.self))?.attachedPlayer !== e.defender : !playerIs(ctx, e.defender, w.defender))) return null;
      return seen({ player: [{ p: e.seat }], ...(e.defender !== null ? { defender: [{ p: e.defender }] } : {}), object: e.objects.map((o) => ({ o })) }, `pa${e.seat}:${e.defender ?? "all"}`);
    }
    case "commitsCrime": {
      // 700.13 (engine 0.25.0): "whenever [a player] commits a crime"
      if (e.type !== "crime" || !playerIs(ctx, e.seat, w.player)) return null;
      return seen({ player: [{ p: e.seat }], spell: [{ o: e.object }] }, `cr${e.object}`);
    }
    case "exploits": {
      // 702.110b (engine 0.33.0): "when this creature exploits a creature": its exploit ability's controller sacrificed
      // a creature as it resolved; `as: { object }` is the sacrificed creature (as it last existed)
      if (e.type !== "exploited" || !objectIs(now, ctx, e.source, w.object ?? "self")) return null;
      return seen({ object: [{ o: e.object }], player: [{ p: e.seat }] }, `ex${e.object}`);
    }
    case "takesInitiative": {
      // 727.2 (engine 0.36.0): "whenever [a player] takes the initiative"
      if (e.type !== "tookInitiative" || !playerIs(ctx, e.seat, w.player)) return null;
      return seen({ player: [{ p: e.seat }] }, `ini${e.seat}`);
    }
    case "entersRoom": {
      // 309.4c (engine 0.36.0): a dungeon's room ability: the marker moved into this room of this dungeon
      if (e.type !== "roomEntered" || e.object !== ctx.self || e.room !== w.room) return null;
      return seen({ player: [{ p: e.seat }] }, `room${e.object}:${e.room}`);
    }
    case "completesDungeon": {
      // 309.7 (engine 0.36.0): "whenever you complete a dungeon"
      if (e.type !== "dungeonCompleted" || !playerIs(ctx, e.seat, w.player)) return null;
      return seen({ player: [{ p: e.seat }] }, `dc${e.seat}:${e.name}`);
    }
    case "turnedFaceUp": {
      // 708.8 (engine 0.37.0): "when this creature is turned face up" (object; player: who turned it up)
      if (e.type !== "turnedFaceUp" || !objectIs(now, ctx, e.object, w.object ?? "self")) return null;
      if (w.player !== undefined && !playerIs(ctx, e.seat, w.player)) return null;
      return seen({ object: [{ o: e.object }], player: [{ p: e.seat }] }, `fu${e.object}`);
    }
    case "transformsInto": {
      // 701.28 (engine 0.37.0): "when this permanent transforms into [face]" (face: 0 front, 1 back; omitted: either)
      if (e.type !== "transformed" || !objectIs(now, ctx, e.object, w.object ?? "self")) return null;
      if (w.face !== undefined && w.face !== e.face) return null;
      return seen({ object: [{ o: e.object }] }, `tf${e.object}:${e.face}`);
    }
    case "losesGame": {
      // 104.3 (engine 0.37.0): "whenever [a player] loses the game"
      if (e.type !== "lose" || !playerIs(ctx, e.seat, w.player)) return null;
      return seen({ player: [{ p: e.seat }] }, `lose${e.seat}`);
    }
    case "becomesMonarch": {
      // 726 (engine 0.25.0): "whenever [a player] becomes the monarch"
      if (e.type !== "becameMonarch" || !playerIs(ctx, e.seat, w.player)) return null;
      return seen({ player: [{ p: e.seat }] }, `mo${e.seat}`);
    }
    case "countersSpell": {
      // 701.6a (engine 0.24.0): "whenever a spell or ability you control counters a spell"; player = who countered it
      if (e.type !== "countered" || e.by === undefined) return null;
      if (!playerIs(ctx, e.by, w.player)) return null;
      return seen({ player: [{ p: e.by }], object: [{ o: e.object }] }, `ctr${e.object}`);
    }
    case "becomesBlocked":
    case "unblocked": {
      // 509.3c / 509.3g (engine 0.24.0): read once blockers are declared; player = the attacker's controller
      if (e.type !== "blockStatus" || e.blocked !== (w.event === "becomesBlocked")) return null;
      if (!objectIs(now, ctx, e.object, w.object)) return null;
      const ctl = chars(now, e.object).controller;
      if (!playerIs(ctx, ctl, w.player)) return null;
      if (w.defender !== undefined && (e.defender === null || !playerIs(ctx, e.defender, w.defender))) return null;
      return seen({ object: [{ o: e.object }], player: [{ p: ctl }], ...(e.defender !== null ? { defender: [{ p: e.defender }] } : {}) }, `bs${e.object}`);
    }
    case "attacks":
    case "blocks":
    case "attacksOrBlocks": {
      const ok = (e.type === "attack" && w.event !== "blocks") || (e.type === "block" && w.event !== "attacks");
      if (!ok) return null;
      const id = (e as { object: ObjectId }).object;
      if (!objectIs(now, ctx, id, w.object)) return null;
      // 506.5 (engine 0.15.0): "attacks alone": it is the only creature declared as an attacker this combat
      if (w.alone === true && (e.type !== "attack" || (now.combat?.attackers.length ?? 0) !== 1)) return null;
      const bind: Record<string, Val> = { object: [{ o: id }] };
      if (e.type === "attack") bind.target = [e.target];
      if (e.type === "block") bind.attacker = [{ o: e.attacker }];
      // engine 0.23.0: "whenever [it] becomes blocked by a creature": `attacker` names the creature blocked
      if (w.attacker !== undefined && (e.type !== "block" || !objectIs(now, ctx, e.attacker, w.attacker))) return null;
      return seen(bind, `${e.type}${id}`);
    }
    case "lifeChange": {
      if (e.type !== "lifeGain" && e.type !== "lifeLoss") return null;
      if (w.change === "gain" && e.type !== "lifeGain") return null;
      if (w.change === "loss" && e.type !== "lifeLoss") return null;
      if (!playerIs(ctx, e.seat, w.player)) return null;
      return seen({ player: [{ p: e.seat }], amount: e.amount }, `${e.type}${e.seat}`);
    }
    case "damage": {
      if (e.type !== "damage" || e.amount <= 0) return null;
      if (w.combat !== undefined && !!e.combat !== w.combat) return null;
      if (w.source !== undefined && !objectIs(maybeObj(now, e.source) ? now : sx, ctx, e.source, w.source)) return null;
      if (w.to !== undefined && !refIs(now, ctx, e.to, w.to)) return null;
      return seen({ source: [{ o: e.source }], target: [e.to], amount: e.amount }, `dmg${e.source}`);
    }
    case "putCounters": {
      if (e.type !== "counters" || e.amount <= 0) return null;
      if (w.kind !== undefined && w.kind !== e.kind) return null;
      const r: Ref | null = e.object !== null ? { o: e.object } : e.seat !== undefined ? { p: e.seat } : null;
      if (!r || !refIs(now, ctx, r, w.on)) return null;
      // engine 0.26.0: by: who put them ("whenever you put one or more counters on a permanent or player")
      if (w.by !== undefined && (e.by === undefined || !playerIs(ctx, e.by, w.by))) return null;
      // 122.6 (engine 0.24.0): "when the twelfth hour counter is put on [it]": the count goes from below N to N or more
      if (typeof w.reaches === "number") {
        const total = e.total ?? (e.object !== null ? maybeObj(now, e.object)?.counters[e.kind] ?? 0 : 0);
        if (!(total - e.amount < w.reaches && w.reaches <= total)) return null;
      }
      return seen({ object: [r], amount: e.amount, ...(e.by !== undefined ? { player: [{ p: e.by }] } : {}) }, `n${"o" in r ? r.o : `p${r.p}`}`);
    }
    case "countersRemoved": {
      // 122.1 (engine 0.18.0): "whenever one or more [kind] counters are removed from [it]"; last: the last one
      if (e.type !== "counters" || e.amount >= 0 || e.object === null) return null;
      if (w.kind !== undefined && w.kind !== e.kind) return null;
      if (w.last === true && (e.total ?? 1) !== 0) return null;
      if (!objectIs(now, ctx, e.object, w.object)) return null;
      return seen({ object: [{ o: e.object }], amount: -e.amount }, `rc${e.object}:${e.kind}`);
    }
    case "chapter": {
      // 715.2b: lore counters put on its Saga bring the count from below N to N or more.
      if (e.type !== "counters" || e.kind !== "lore" || e.amount <= 0 || e.object === null) return null;
      if (!objectIs(now, ctx, e.object, "self")) return null;
      const total = e.total ?? (maybeObj(now, e.object)?.counters.lore ?? 0);
      const before = total - e.amount;
      const list: number[] = Array.isArray(w.chapter) ? w.chapter : [w.chapter];
      const hit = list.find((n) => before < n && n <= total);
      if (hit === undefined) return null;
      return seen({ object: [{ o: e.object }], amount: hit }, `ch${e.object}:${hit}`);
    }
    case "unlocksDoor": {
      // 709.5h (engine 0.31.0): "When you unlock this door": `door` is the half (0 or 1) the ability is printed on
      if (e.type !== "unlocked" || !objectIs(now, ctx, e.object, w.object ?? "self")) return null;
      if (w.door !== undefined && w.door !== e.door) return null;
      // 709.5i (engine 0.37.0): "whenever you fully unlock a Room": this unlock left no door locked
      if (w.fully === true && (maybeObj(now, e.object)?.unlocked?.length ?? 0) < 2) return null;
      if (w.player !== undefined && !playerIs(ctx, e.seat, w.player)) return null;
      return seen({ object: [{ o: e.object }], player: [{ p: e.seat }] }, `ul${e.object}:${e.door}`);
    }
    case "levelUp": {
      // 717.2a: "When this Class becomes level N"
      if (e.type !== "levelUp" || !objectIs(now, ctx, e.object, w.object ?? "self")) return null;
      if (w.level !== undefined && w.level !== e.level) return null;
      return seen({ object: [{ o: e.object }] }, `lv${e.object}:${e.level}`);
    }
    case "createTokens": {
      if (e.type !== "tokenCreated" || !maybeObj(now, e.object)) return null;
      if (!playerIs(ctx, chars(now, e.object).controller, w.controller)) return null;
      if (w.token !== undefined && !tokenFits(maybeObj(now, e.object)!.def, w.token)) return null; // engine 0.16.0
      return seen({ object: [{ o: e.object }] }, `t${e.object}`);
    }
    case "becomesTarget": {
      // engine 0.34.0: player: a targeted player ("whenever you become the target"); with object too, either one counts
      if (e.type === "targetedPlayer") {
        if (w.player === undefined || !playerIs(ctx, e.player, w.player)) return null;
        if (!playerIs(ctx, e.seat, w.by)) return null;
        if (w.targetedBy !== undefined && !objectIs(now, ctx, e.object, w.targetedBy)) return null;
        return seen({ spell: [{ o: e.object }], player: [{ p: e.player }], targeter: [{ p: e.seat }] }, `tgp${e.object}:${e.player}`);
      }
      if (e.type !== "targeted") return null;
      if (w.player !== undefined && w.object === undefined) return null;
      if (!playerIs(ctx, e.seat, w.by)) return null;
      if (!objectIs(now, ctx, e.target, w.object)) return null;
      // engine 0.17.0: targetedBy: what did the targeting ("becomes the target of a spell": { kind: "spell" })
      if (w.targetedBy !== undefined && !objectIs(now, ctx, e.object, w.targetedBy)) return null;
      return seen({ spell: [{ o: e.object }], object: [{ o: e.target }], player: [{ p: e.seat }] }, `tg${e.object}:${e.target}`);
    }
    case "scries":
    case "surveils":
    case "mills":
    case "proliferates":
    case "flipsCoin":
    case "manifestsDread": {
      // engine 0.34.0: "whenever you scry / surveil", "whenever one or more [creature] cards are milled" (cards: a
      // selector the milled cards must fit, as they are in the graveyard), "whenever you proliferate", "whenever you
      // win a coin flip" (won)
      const action = { scries: "scry", surveils: "surveil", mills: "mill", proliferates: "proliferate", flipsCoin: "flipCoin", manifestsDread: "manifestDread" }[w.event as string];
      if (e.type !== "keywordAction" || e.action !== action || !playerIs(ctx, e.seat, w.player)) return null;
      if (w.won !== undefined && e.won !== w.won) return null;
      const objs = (e.objects ?? []).filter((id) => w.cards === undefined || objectIs(now, ctx, id, w.cards));
      if (w.event === "mills" && !objs.length) return null;
      return seen({ player: [{ p: e.seat }], object: objs.map((o) => ({ o })), amount: w.event === "mills" ? objs.length : e.amount, count: objs.length }, `ka${action}${e.seat}:${(e.objects ?? []).join(",")}:${e.amount}`);
    }
    case "rollsDie": {
      // engine 0.34.0 (706): "whenever you roll a die"; as: { amount } binds the result
      if (e.type !== "dieRolled" || !playerIs(ctx, e.seat, w.player)) return null;
      return seen({ player: [{ p: e.seat }], amount: e.result }, `die${e.seat}:${e.result}:${e.sides}`);
    }
    case "searched": {
      // "Whenever an opponent searches their library" (701.23): `player` is who searched
      if (e.type !== "searched") return null;
      if (!playerIs(ctx, e.seat, w.player)) return null;
      return seen({ player: [{ p: e.seat }] }, `se${e.seat}:${e.library}`);
    }
    case "ringTempts":
    case "ringBearerChosen": {
      // 701.54c (engine 0.23.0): "whenever the Ring tempts you" (even with no creature to choose); "whenever you choose a
      // creature as your Ring-bearer" (only when one was chosen, the same one again included, 701.54b)
      if (e.type !== "ringTempts" || !playerIs(ctx, e.seat, w.player)) return null;
      if (w.event === "ringBearerChosen" && (e.bearer === null || !objectIs(now, ctx, e.bearer, w.object))) return null;
      return seen({ player: [{ p: e.seat }], ...(e.bearer !== null ? { object: [{ o: e.bearer }] } : {}) }, `rt${e.seat}:${e.bearer ?? "none"}`);
    }
    case "designated": {
      // engine 0.35.0: "when this creature becomes monstrous" (701.37b), "whenever a creature becomes suspected",
      // "whenever this becomes saddled" (702.171b); mark names which, player who did it
      if (e.type !== "designated" || !maybeObj(now, e.object)) return null;
      if (w.mark !== undefined && w.mark !== e.mark) return null;
      if (!objectIs(now, ctx, e.object, w.object) || !playerIs(ctx, e.seat, w.player)) return null;
      return seen({ object: [{ o: e.object }], player: [{ p: e.seat }] }, `dg${e.object}:${e.mark}`);
    }
    case "exerted": {
      // 701.43 (engine 0.23.0): a permanent was exerted ("When you do", the reflexive trigger of 701.43d)
      if (e.type !== "exerted" || !maybeObj(now, e.object)) return null;
      if (!objectIs(now, ctx, e.object, w.object) || !playerIs(ctx, e.seat, w.player)) return null;
      return seen({ object: [{ o: e.object }], player: [{ p: e.seat }] }, `x${e.object}`);
    }
    case "becomesTapped":
    case "becomesUntapped": {
      // 701.26a (engine 0.14.0): a permanent becomes tapped for any reason (a cost, mana, an effect, attacking);
      // engine 0.15.0: or untapped (the untap step, an effect, a cost)
      if (e.type !== (w.event === "becomesTapped" ? "tap" : "untap") || !maybeObj(now, e.object)) return null;
      if (!objectIs(now, ctx, e.object, w.object)) return null;
      return seen({ object: [{ o: e.object }], player: [{ p: chars(now, e.object).controller }] }, `${e.type === "tap" ? "t" : "u"}${e.object}`);
    }
    case "tapForMana": {
      // engine 0.20.0, 605.1b: one that targets or adds no mana (Forbidden Orchard, Treasure Nabber) uses the stack;
      // the triggered mana abilities among them are run by tapForManaTriggers as the mana is added
      if (e.type !== "tappedForMana" || !maybeObj(now, e.object)) return null;
      if (!objectIs(now, ctx, e.object, w.object)) return null;
      if (typeof w.mana === "string" && !e.mana.includes(manaWanted(now, ctx.self, w.mana) as ManaType)) return null;
      return seen({ object: [{ o: e.object }], player: [{ p: e.seat }], __produced: e.mana.join("") }, `tm${e.object}`);
    }
    default:
      return null;
  }
}

/**
 * 605.1b, 106.12a: triggered mana abilities ("Whenever enchanted land is tapped for mana, its controller adds an
 * additional {G}"). They don't use the stack: they resolve right after the mana ability that triggered them
 * (605.4a). Returns each one that triggers on `tapped` being tapped for mana, with its bindings.
 */
export function tapForManaTriggers(s: GameState, tapped: ObjectId, produced: string[] = []): { source: ObjectId; controller: Seat; effect: TriggerDef["effect"]; vars: Record<string, Val> }[] {
  const out: { source: ObjectId; controller: Seat; effect: TriggerDef["effect"]; vars: Record<string, Val> }[] = [];
  const made = { __produced: [...new Set(produced)].join("") };
  for (const id of s.zones.battlefield) {
    const o = maybeObj(s, id);
    if (!o || o.status.phasedOut) continue;
    for (const t of objectTriggers(chars(s, id).abilities)) {
      if (t.when.event !== "tapForMana" || !isManaTrigger(t)) continue;
      const ctx = ctxFor(s, o);
      if (!objectIs(s, ctx, tapped, t.when.object)) continue;
      // "Whenever you tap a permanent for {C}" (Forsaken Monument): `mana` names the type that must be among what it made
      if (typeof t.when.mana === "string" && !produced.includes(manaWanted(s, id, t.when.mana))) continue;
      const vars = { ...made, ...bindings(t.when, seen({ object: [{ o: tapped }], player: [{ p: chars(s, tapped).controller }] }, "")) };
      if (t.if !== undefined && !test(s, { ...ctx, vars }, t.if)) continue;
      out.push({ source: id, controller: ctx.controller, effect: t.effect, vars });
    }
  }
  // engine 0.20.0: "Until end of turn, whenever a player taps an Island for mana, that player adds an additional {U}"
  // (High Tide): a delayed triggered mana ability made with `thisTurn`
  for (const d of s.delayedTriggers) {
    if (d.thisTurn !== s.turn.number || d.when.event !== "tapForMana" || !isManaTrigger({ when: d.when, effect: d.effect })) continue;
    const ctx: EvalCtx = { controller: d.controller, self: d.source, vars: d.vars, x: 0, castWith: [], moved: d.moved };
    if (!objectIs(s, ctx, tapped, d.when.object)) continue;
    if (typeof d.when.mana === "string" && !produced.includes(d.when.mana)) continue;
    const vars = { ...d.vars, ...made, ...bindings(d.when, seen({ object: [{ o: tapped }], player: [{ p: chars(s, tapped).controller }] }, "")) };
    out.push({ source: d.source, controller: d.controller, effect: d.effect, vars });
  }
  return out;
}

/** The mana type a tapForMana pattern's `mana` names; engine 0.28.0: "chosen" is the source's chosen color (Caged Sun, 607.2d). */
function manaWanted(s: GameState, self: ObjectId, mana: string): string {
  return mana === "chosen" ? (chosenOf(s, self)?.color ?? "") || "(none chosen)" : mana;
}

/**
 * 605.1b: a triggered mana ability triggers from a mana ability, adds mana and has no target. Anything else that
 * watches "tapped for mana" (a token for an opponent, gaining control) is an ordinary triggered ability.
 */
export function isManaTrigger(t: Pick<TriggerDef, "when" | "effect"> & { targets?: unknown }): boolean {
  if (t.when.event !== "tapForMana" || (Array.isArray(t.targets) && t.targets.length)) return false;
  const text = JSON.stringify(t.effect);
  return text.includes('"addMana"') && !text.includes('"target"');
}

/**
 * 603.2c: an ability triggers once each time its event happens. A pattern that binds `count`
 * ("whenever you discard one or more cards ... that many") triggers once for all the matching events at once.
 */
function group(when: JsonObject, hits: Seen[]): Seen[] {
  if (!hits.length) return [];
  const as = (when.as ?? {}) as Record<string, string>;
  // engine 0.33.0 (120.2, 510.2): "whenever [it] is dealt damage" (a damage pattern with no source) triggers once for
  // each recipient of damage dealt at the same time, however many sources dealt it; amount is the total, source all
  if (!("count" in as) && when.event === "damage" && when.source === undefined) {
    const byTo = new Map<string, Seen[]>();
    for (const h of hits) {
      const r = (h.bind.target as Ref[])[0];
      const k = "p" in r ? `p${r.p}` : `o${r.o}`;
      byTo.set(k, [...(byTo.get(k) ?? []), h]);
    }
    return [...byTo.values()].map((hs) =>
      hs.length === 1 ? hs[0] : { ...hs[0], key: `dmgTo${hs[0].key}`, bind: { ...hs[0].bind, amount: hs.reduce((n, h) => n + (h.bind.amount as number), 0), source: hs.flatMap((h) => h.bind.source as Ref[]) } },
    );
  }
  if (!("count" in as)) return hits;
  // engine 0.17.0 (603.2c): "one or more ... deal combat damage to a player" triggers once for each player dealt
  // damage (`perPlayer: true`); each batch binds that player as `target` and the sources together as `source`
  if (when.perPlayer === true) {
    const byPlayer = new Map<string, Seen[]>();
    for (const h of hits) {
      // engine 0.24.0: on an unblocked pattern the batch is per attacking player ("that player")
      const r = ((h.bind.target ?? h.bind.player) as Ref[] | undefined)?.[0];
      const k = r ? ("p" in r ? `p${r.p}` : `o${r.o}`) : "none";
      byPlayer.set(k, [...(byPlayer.get(k) ?? []), h]);
    }
    return [...byPlayer.entries()].map(([k, hs]) => {
      const b = batch(hs, `group:${k}`);
      return { ...b, bind: { ...b.bind, source: hs.flatMap((h) => (h.bind.source as Ref[] | undefined) ?? []) } };
    });
  }
  return [batch(hits, "group")];
}

/** engine 0.17.0: which of that player's spells this turn of these card types this one is (1 = the first). */
function nthAmong(s: GameState, seat: Seat, object: ObjectId, f: { types?: string[]; notTypes?: string[]; subtypes?: string[] }): number {
  const typed = (c: CastRecord, ts: string[]) => ts.some((t) => c.types.some((x) => x.toLowerCase() === t.toLowerCase()));
  // engine 0.35.0: subtypes ("your first Human creature spell each turn", Torgal; "first Otter spell", Alania)
  const sub = (c: CastRecord, ts: string[]) => ts.some((t) => (c.subtypes ?? []).includes(t));
  const list = (s.turnMemory.casts ?? []).filter((c) => c.seat === seat && (!f.types || typed(c, f.types)) && (!f.notTypes || !typed(c, f.notTypes)) && (!f.subtypes || sub(c, f.subtypes)));
  return list.findIndex((c) => c.object === object) + 1;
}

function batch(hits: Seen[], key: string): Seen {
  const objects = hits.flatMap((h) => (Array.isArray(h.bind.object) ? (h.bind.object as Ref[]) : []));
  const moved = Object.assign({}, ...hits.map((h) => h.moved)) as Record<number, number>;
  // engine 0.34.0: a batch's amount is the total of its events (damage dealt by every creature in the batch, counters put)
  const amounts = hits.map((h) => h.bind.amount).filter((n): n is number => typeof n === "number");
  const amount: Record<string, Val> = amounts.length === hits.length && amounts.length ? { amount: amounts.reduce((n, x) => n + x, 0) } : {};
  return { bind: { ...hits[0].bind, object: objects, count: hits.length, ...amount }, moved, key, ev: hits[0].ev };
}

/** The values a pattern's `as:` asks for, under the names it gives them. */
function bindings(when: JsonObject, hit: Seen): Record<string, Val> {
  const out: Record<string, Val> = {};
  for (const [field, name] of Object.entries((when.as ?? {}) as Record<string, string>)) if (hit.bind[field] !== undefined) out[name] = hit.bind[field];
  return out;
}

function pending(now: GameState, look: GameState, o: GameObject, t: TriggerDef, hit: Seen, fresh: GameEvent[]): Omit<PendingTrigger, "id"> | null {
  const sx = maybeObj(now, o.id) ? now : look;
  const ctx: EvalCtx = { ...ctxFor(sx, o), vars: bindings(t.when, hit), moved: hit.moved };
  // engine 0.26.0 (603.2, 603.4): a trigger condition that is part of the trigger event ("whenever an opponent who
  // controls ... draws a card"): checked only as it triggers, never again on resolution (unlike an intervening "if").
  if (t.when.onlyIf !== undefined && !test(sx, ctx, t.when.onlyIf)) return null;
  // 603.4: an intervening "if" clause: the ability triggers only if the condition is true now.
  if (t.if !== undefined && !test(sx, ctx, t.if)) return null;
  // 400.7e: an ability that triggers on its own source moving to a public zone can find the new object.
  let source = o.id;
  const own = fresh.find((e): e is Extract<GameEvent, { type: "zoneChange" }> => e.type === "zoneChange" && e.oldId === o.id);
  if (own && own.to !== "hand" && own.to !== "library" && maybeObj(now, own.newId)) source = own.newId;
  const name = chars(sx, o.id).name;
  return {
    controller: ctx.controller,
    source,
    sourceCard: o.cardId,
    def: t.def,
    face: t.face,
    index: t.index,
    ...(t.part ? { part: t.part } : {}),
    name,
    trigger: { vars: ctx.vars, moved: { ...hit.moved, ...(source !== o.id ? { [o.id]: source } : {}) } },
  };
}

function fromDelayed(s: GameState, d: DelayedTrigger, hit: Seen): Omit<PendingTrigger, "id"> {
  return {
    controller: d.controller,
    source: d.source,
    sourceCard: d.sourceCard,
    def: d.def,
    face: 0,
    index: -1,
    name: d.def.faces[0].name,
    trigger: { vars: { ...d.vars, ...bindings(d.when, hit) }, moved: { ...d.moved, ...hit.moved }, effect: d.effect },
  };
}

/** 800.4a: a player who leaves takes their waiting and delayed triggered abilities with them. */
export function dropTriggersOf(s: GameState, seat: Seat): GameState {
  const p = s.pendingTriggers.filter((t) => t.controller !== seat);
  const d = s.delayedTriggers.filter((t) => t.controller !== seat);
  if (p.length === s.pendingTriggers.length && d.length === s.delayedTriggers.length) return s;
  return { ...s, pendingTriggers: p, delayedTriggers: d };
}
