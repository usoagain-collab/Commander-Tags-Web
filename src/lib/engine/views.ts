// Sanitized seat views (engine-design.md section 6, PR 5).
//
// `view(state, seat)` builds what one seat may see, from the ground up: each field below is copied on
// purpose, so a field added to the state later stays hidden until someone decides to show it here.
// `viewEvents` filters a step's events the same way.
//
// What is hidden:
// - other players' hands (a count, plus cards they revealed that this seat still knows);
// - every library's order and contents (a count, plus cards this seat has seen there, as an unordered set);
// - a face-down card's face, from everyone but its controller (708.5);
// - other seats' decisions (only "seat 2 is choosing");
// - the random number generator, physical card numbers and last known information.
//
// Object ids are shown only for objects the seat can see. Every zone change makes a new id (400.7), and no
// view or event shows an id while its object is hidden, so an id can't tie a hidden card to a known one:
// a card searched out of a library arrives in hand under a new id nobody else has seen.

import { chars, rulesInForce } from "./chars";
import { topOfLibrary } from "./lang/eval";
import { printedFace } from "./cards";
import { controlledBy, decider } from "./player-control";
import { pmapForEach, pmapGet, pmapSet } from "./pmap";
import type { Combat, Decision, GameEvent, GameObject, GameState, ManaPool, ObjectId, Seat, Step, ZoneName } from "./types";

/** A seat, or null for a spectator (who sees only public facts). */
export type Viewer = Seat | null;

export type ObjectView = {
  id: ObjectId;
  zone: ZoneName;
  owner: Seat;
  controller: Seat;
  name: string | null; // null: face down, and this seat can't see its face
  manaCost?: string | null;
  typeLine?: string;
  text?: string;
  power?: number | null;
  toughness?: number | null;
  tapped: boolean;
  faceDown: boolean;
  upFace: number;
  counters: Record<string, number>;
  damage: number;
  attachedTo: ObjectId | Seat | null;
  /** engine 0.30.0: the player an enchant-player Aura is attached to. */
  attachedPlayer?: Seat;
  /** 310.9 (engine 0.32.0): a battle's protector (its defense is its defense counters, 310.4c). */
  protector?: Seat;
  summoningSick: boolean;
  token?: true;
  /** 702.26: phased out (treated as though it does not exist until it phases in). */
  phasedOut?: true;
  commander?: true;
  /** An ability on the stack: the object it came from, and the words of a manual one. */
  abilityOf?: ObjectId;
  manual?: string;
};

export type SeatInfo = {
  seat: Seat;
  life: number;
  poison: number;
  pool: ManaPool;
  lost: boolean;
  lossReason: string | null;
  handCount: number;
  libraryCount: number;
  /** Own hand in full; another player's hand: only the cards this seat knows. */
  hand: ObjectView[];
  /** Library cards this seat has seen and still knows, sorted by id (never in library order). */
  knownLibrary: ObjectView[];
  graveyard: ObjectView[];
  /** 903.10a: combat damage taken from each commander, by the commander's name. */
  commanderDamage: { commander: string; owner: Seat; total: number }[];
};

export type SeatView = {
  viewer: Viewer;
  engineVersion: string;
  turn: { number: number; activeSeat: Seat; step: Step };
  priority: Seat | null;
  seats: SeatInfo[];
  battlefield: ObjectView[];
  stack: ObjectView[];
  exile: ObjectView[];
  command: ObjectView[];
  combat: Pick<Combat, "attackers" | "blockers" | "blocked"> | null;
  /** This seat's own decision in full; anyone else's as "seat N is choosing". */
  decision: Decision | { seat: Seat; choosing: true } | null;
  /** Commander casts so far (903.8: the tax is {2} for each). */
  commanderCasts: { commander: string; owner: Seat; casts: number }[];
  over: boolean;
  winner: Seat | null;
};

const HIDDEN_ZONES = new Set<ZoneName>(["hand", "library"]);

/** Can this seat see this object's face? */
export function canSee(o: GameObject, viewer: Viewer, also?: Seat[]): boolean {
  // 724.4 (engine 0.31.0): a player controlling another sees everything that player could see
  if (also?.length && also.some((x) => canSee(o, x))) return true;
  const known = viewer !== null && !!o.knownTo?.includes(viewer);
  if (o.zone === "hand") return known || o.owner === viewer;
  if (o.zone === "library") return known;
  if (o.status.faceDown) return known || (o.zone === "battlefield" ? o.controller === viewer : o.owner === viewer);
  return true;
}

/** Can this seat refer to the object at all (a face-down permanent can be referred to, its face can't be seen)? */
export function canRefer(s: GameState, viewer: Viewer, id: ObjectId): boolean {
  const o = pmapGet(s.objects, id);
  if (!o) return false;
  return HIDDEN_ZONES.has(o.zone) ? canSee(o, viewer) : true;
}

function objectView(s: GameState, o: GameObject, viewer: Viewer, also?: Seat[]): ObjectView {
  const base = {
    id: o.id,
    zone: o.zone,
    owner: o.owner,
    controller: o.zone === "battlefield" || o.zone === "stack" ? chars(s, o.id).controller : o.owner,
    tapped: o.status.tapped,
    faceDown: !!o.status.faceDown,
    upFace: o.status.upFace,
    counters: { ...o.counters },
    damage: o.damage,
    attachedTo: o.attachedTo,
    ...(o.attachedPlayer !== undefined ? { attachedPlayer: o.attachedPlayer } : {}),
    ...(o.protector !== undefined && o.zone === "battlefield" ? { protector: o.protector } : {}),
    summoningSick: o.summoningSick,
    ...(o.isToken ? { token: true as const } : {}),
    ...(o.status.phasedOut ? { phasedOut: true as const } : {}),
  };
  if (o.status.faceDown && !canSee(o, viewer, also)) return { ...base, upFace: 0, name: null };
  const c = chars(s, o.id);
  const f = o.ability ? null : printedFace(o);
  // 708.5, 406.3 (engine 0.23.0): a seat that may look at a face-down card sees its face; it is still a 2/2 with no
  // name for the game (power and toughness stay the face-down values)
  if (o.status.faceDown && !o.ability) {
    const real = o.def.faces[0];
    return { ...base, name: real.name, manaCost: real.manaCost, typeLine: real.typeLine, text: real.oracleText, power: c.power, toughness: c.toughness, ...(o.isCommander ? { commander: true as const } : {}) };
  }
  return {
    ...base,
    name: o.ability ? `Ability of ${c.name}` : c.name,
    manaCost: c.manaCost,
    typeLine: f?.typeLine ?? "",
    text: f?.oracleText ?? "",
    power: c.power,
    toughness: c.toughness,
    ...(o.isCommander ? { commander: true as const } : {}),
    ...(o.ability ? { abilityOf: o.ability.source } : {}),
    ...(o.ability?.manual ? { manual: o.ability.manual } : {}),
  };
}

/** Names of commander cards by their card number, found once per view. */
function commanderNames(s: GameState): Map<number, { name: string; owner: Seat }> {
  const out = new Map<number, { name: string; owner: Seat }>();
  pmapForEach(s.objects, (o) => {
    if (o.isCommander) out.set(o.cardId, { name: o.def.faces[0].name, owner: o.owner });
  });
  return out;
}

export function view(s: GameState, viewer: Viewer): SeatView {
  // 724.4: the players this seat controls right now (their hands, and their decisions, are this seat's to see)
  const also = viewer === null || !s.playerControl?.length && s.pendingDecision?.by === undefined ? undefined : controlledBy(s, viewer);
  const ov = (id: ObjectId) => objectView(s, pmapGet(s.objects, id)!, viewer, also);
  const visible = (ids: ObjectId[]) => ids.filter((id) => canSee(pmapGet(s.objects, id)!, viewer, also)).map(ov);
  const needNames = s.seatOrder.some((x) => Object.keys(s.seats[x].commanderDamage).length) || Object.keys(s.gameMemory.commanderCasts).length;
  const names = needNames ? commanderNames(s) : new Map<number, { name: string; owner: Seat }>();
  const named = (card: string) => names.get(Number(card)) ?? { name: "a commander", owner: -1 };
  const d = s.pendingDecision;
  return {
    viewer,
    engineVersion: s.engineVersion,
    turn: { number: s.turn.number, activeSeat: s.turn.activeSeat, step: s.turn.step },
    priority: s.priority.seat,
    seats: s.seatOrder.map((seat) => {
      const p = s.seats[seat];
      return {
        seat,
        life: p.life,
        poison: p.poison,
        pool: { ...p.pool },
        ...(p.restrictedMana?.length ? { restrictedMana: p.restrictedMana.map((r) => ({ mana: r.mana, source: r.source })) } : {}),
        lost: p.lost,
        lossReason: p.lossReason,
        handCount: s.zones.hand[seat].length,
        libraryCount: s.zones.library[seat].length,
        hand: visible(s.zones.hand[seat]),
        knownLibrary: visible(s.zones.library[seat].slice().sort((a, b) => a - b)),
        graveyard: s.zones.graveyard[seat].map(ov),
        commanderDamage: Object.entries(p.commanderDamage).map(([card, total]) => ({ commander: named(card).name, owner: named(card).owner, total })),
      };
    }),
    // 702.26: phased-out permanents are public; they show with `phasedOut` (the table can draw them faded)
    battlefield: [...s.zones.battlefield, ...(s.zones.phased ?? [])].map(ov),
    stack: s.zones.stack.map(ov),
    exile: s.zones.exile.map(ov),
    command: s.zones.command.map(ov),
    combat: s.combat ? { attackers: s.combat.attackers.map((a) => ({ ...a })), blockers: s.combat.blockers.map((b) => ({ ...b })), blocked: s.combat.blocked.slice() } : null,
    // 724.5: a controlled player's decision goes to the player controlling them
    decision: !d ? null : decider(d) === viewer ? d : { seat: d.seat, choosing: true },
    commanderCasts: Object.entries(s.gameMemory.commanderCasts).map(([card, casts]) => ({ commander: named(card).name, owner: named(card).owner, casts })),
    over: s.over,
    winner: s.winner,
  };
}

// ---------------------------------------------------------------- events

/** An event as one seat sees it: ids of objects it can't see become null, card numbers are dropped. */
export type ViewEvent = { type: GameEvent["type"]; [field: string]: unknown };

const ID_FIELDS = ["object", "oldId", "newId", "source", "target", "original", "attacker"] as const;

/**
 * A step's events for one seat. An id is shown only if the seat could see that object before or after the
 * step; objects that existed only in the middle of the step (a card drawn and discarded at once) are hidden.
 */
export function viewEvents(events: GameEvent[], before: GameState, after: GameState, viewer: Viewer): ViewEvent[] {
  const seen = (id: unknown): boolean => typeof id === "number" && (canRefer(before, viewer, id) || canRefer(after, viewer, id));
  return events.map((e) => {
    const out: ViewEvent = { ...e };
    delete out.card; // physical card numbers would tie a hidden card to a known one
    for (const k of ID_FIELDS) if (k in out && out[k] !== null && !seen(out[k])) out[k] = null;
    if ("to" in out && out.to && typeof out.to === "object" && "o" in (out.to as object) && !seen((out.to as { o: number }).o)) out.to = { o: null };
    if (e.type === "look" && e.seat !== viewer) {
      delete out.objects;
      out.count = e.objects.length;
    } else if ("objects" in out && Array.isArray(out.objects)) out.objects = (out.objects as number[]).filter(seen);
    return out;
  });
}

// ---------------------------------------------------------------- what seats know

/**
 * After a step: cards revealed or looked at stay known to those who saw them while they stay where they are;
 * a card put into a hand or library from a public zone stays known to everyone; a shuffle forgets every card
 * in that library (engine-design.md section 6). Returns the same state when nothing changed.
 */
export function noteKnowledge(s0: GameState, events: GameEvent[]): GameState {
  let s = s0;
  const mark = (id: ObjectId, seats: Seat[]) => {
    const o = pmapGet(s.objects, id);
    if (!o || (!HIDDEN_ZONES.has(o.zone) && !o.status.faceDown)) return;
    const known = new Set(o.knownTo ?? []);
    const before = known.size;
    for (const x of seats) known.add(x);
    if (known.size === before) return;
    s = { ...s, objects: setIn(s, { ...o, knownTo: [...known].sort((a, b) => a - b) }) };
  };
  for (const e of events) {
    if (e.type === "reveal") for (const id of e.objects) mark(id, s.seatOrder);
    else if (e.type === "look") for (const id of e.objects) mark(id, [e.seat]);
    else if (e.type === "zoneChange" && !HIDDEN_ZONES.has(e.from) && HIDDEN_ZONES.has(e.to)) mark(e.newId, s.seatOrder);
    else if (e.type === "shuffle") {
      for (const id of s.zones.library[e.seat] ?? []) {
        const o = pmapGet(s.objects, id);
        if (o?.knownTo) {
          const { knownTo: _gone, ...rest } = o;
          void _gone;
          s = { ...s, objects: setIn(s, rest) };
        }
      }
    }
  }
  // 401.5: "You may look at the top card of your library any time" (ruleEffect lookAtTop: "you"): its controller knows
  // the top card. While a spell is being cast or an ability activated, a new top card can't be looked at yet.
  if (!s.casting) {
    for (const r of rulesInForce(s)) {
      // 401.5 (engine 0.19.0): "play with the top card of your library revealed": every player knows it
      if (r.rule.topRevealed !== undefined) for (const seat of s.seatOrder) if (lookCovers(r.rule.topRevealed, r.controller, seat)) for (const id of topOfLibrary(s, seat, 1)) mark(id, s.seatOrder);
      if (r.rule.lookAtTop === undefined) continue;
      for (const seat of s.seatOrder) if (lookCovers(r.rule.lookAtTop, r.controller, seat)) for (const id of topOfLibrary(s, seat, 1)) mark(id, [r.controller]);
    }
  }
  return s;
}

const lookCovers = (who: unknown, controller: Seat, seat: Seat) => (who === "you" || who === true ? seat === controller : who === "each" ? true : false);

const setIn = (s: GameState, o: GameObject) => pmapSet(s.objects, o.id, o);

/**
 * Did this step show anyone something hidden, or use the random number generator (engine-design.md
 * section 7)? Such a step is an information boundary: online tables never undo past one. Erring on the side
 * of "yes" is safe: casting or playing a card from a hand, drawing, looking, revealing, searching, shuffling.
 */
export function revealsInformation(before: GameState, after: GameState, events: GameEvent[]): boolean {
  if (after === before) return false;
  if (after.rng !== before.rng) return true;
  for (const e of events) {
    if (e.type === "draw" || e.type === "reveal" || e.type === "look" || e.type === "searched" || e.type === "shuffle") return true;
    if (e.type === "zoneChange" && HIDDEN_ZONES.has(e.from)) return true;
  }
  return false;
}
