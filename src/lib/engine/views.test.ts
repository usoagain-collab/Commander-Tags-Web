// PR 5 gate: the hidden-card check. 1,000 random games at a private table (changes by hand allowed, so
// searches, reveals, draws and moves by hand happen too). After every action, every seat's view and a
// spectator's, and every seat's copy of that action's events, are scanned for any id of a card that seat
// can't see: another player's hand, any library, a face-down card. The scan works from the raw state, not
// from views.ts's own rules, so a mistake there shows up here. Zero leaks.
import { describe, expect, it } from "vitest";
import { step } from "./engine";
import { checkInvariants } from "./invariants";
import { pmapGet } from "./pmap";
import { randomAction } from "./random-player";
import { seedRng } from "./rng";
import { createGame, type GameSetup } from "./setup";
import { COMPANION, PARTNER_A, PARTNER_B, RAVAGER, combatDeck, mixedDeck, omoManualDeck } from "./test-cards";
import { view, viewEvents, type Viewer } from "./views";
import type { GameEvent, GameState, ObjectId, Seat } from "./types";

const GAMES = Number(process.env.VIEW_GAMES ?? 1000);
const MAX_ACTIONS = 300;
const OMO = omoManualDeck();

/** Ids a viewer must never see in this state: others' hands, every library, others' face-down cards (minus what it was shown). */
function secretIds(s: GameState, v: Viewer): Set<ObjectId> {
  const out = new Set<ObjectId>();
  const known = (id: ObjectId) => v !== null && !!pmapGet(s.objects, id)?.knownTo?.includes(v);
  for (const seat of s.seatOrder) {
    if (seat !== v) for (const id of s.zones.hand[seat]) if (!known(id)) out.add(id);
    for (const id of s.zones.library[seat]) if (!known(id)) out.add(id);
  }
  for (const id of [...s.zones.battlefield, ...s.zones.exile]) {
    const o = pmapGet(s.objects, id)!;
    const mine = o.zone === "battlefield" ? o.controller === v : o.owner === v;
    if (o.status.faceDown && !mine && !known(id)) out.add(id);
  }
  return out;
}

const ID_KEYS = new Set(["id", "object", "oldId", "newId", "source", "target", "original", "attacker", "blocker", "attachedTo", "abilityOf", "objects", "o"]);
const FORBIDDEN_KEYS = new Set(["rng", "card", "cardId", "knownTo", "lki", "lastKnown", "def", "checkpoint", "libraryOrder"]);

/** Every id-like number in a view or event (skipping the viewer's own decision, which is theirs to see). */
function scan(x: unknown, hit: (id: number, path: string) => void, problems: string[], path = ""): void {
  if (Array.isArray(x)) return x.forEach((y, i) => scan(y, hit, problems, `${path}[${i}]`));
  if (!x || typeof x !== "object") return;
  for (const [k, val] of Object.entries(x)) {
    if (FORBIDDEN_KEYS.has(k)) problems.push(`${path}.${k} is in a view`);
    if (ID_KEYS.has(k)) {
      for (const n of Array.isArray(val) ? val : [val]) if (typeof n === "number") hit(n, `${path}.${k}`);
    }
    scan(val, hit, problems, `${path}.${k}`);
  }
}

type Result = { problems: string[]; leaks: string[]; views: number; actions: number; manual: number; known: number; over: boolean };

function playAndScan(seed: number): Result {
  const players = 2 + (seed % 3);
  const kind = seed % 3; // 0: the Omo deck with no scripts; 1: plain decks; 2: combat decks with triggers
  const seat = (i: number) => {
    if (kind === 0) return { deck: OMO.deck, commanders: [OMO.commander] };
    if (kind === 1) return { deck: mixedDeck(24 + ((seed + i) % 17)) };
    const commanders = (seed + i) % 3 === 0 ? [PARTNER_A, PARTNER_B] : [RAVAGER];
    return { deck: combatDeck(24 + ((seed + i) % 17)), commanders, ...((seed + i) % 5 === 0 ? { companion: COMPANION } : {}) };
  };
  const setup: GameSetup = { seed, seats: Array.from({ length: players }, (_, i) => seat(i)), table: { mode: "private" } };
  let s = createGame(setup).state;
  let rng = seedRng(`views-${seed}`);
  const out: Result = { problems: [], leaks: [], views: 0, actions: 0, manual: 0, known: 0, over: false };
  const viewers: Viewer[] = [...s.seatOrder, null];
  let secrets = new Map(viewers.map((v) => [v, secretIds(s, v)]));
  while (!s.over && out.actions < MAX_ACTIONS) {
    const pick = randomAction(s, rng, { concedeChance: 0.0005, manualChance: 0.06 })!;
    rng = pick.rng;
    const before = s;
    const r = step(s, pick.seat, pick.action);
    out.actions++;
    if (pick.action.kind === "manual") out.manual++;
    if (r.error) out.problems.push(`seed ${seed}, action ${out.actions}: refused ${r.error} (${JSON.stringify(pick.action)})`);
    s = r.state;
    for (const p of checkInvariants(s)) out.problems.push(`seed ${seed}, action ${out.actions}: ${p}`);
    const next = new Map(viewers.map((v) => [v, secretIds(s, v)]));
    for (const v of viewers) {
      if (v !== null && s.seats[v].lost && before.seats[v].lost) continue;
      const after = next.get(v)!;
      const was = secrets.get(v)!;
      const tag = `seed ${seed}, action ${out.actions}, viewer ${v}`;
      const sv = view(s, v);
      out.views++;
      const { decision, ...rest } = sv;
      const own = decision && "options" in decision && (decision.by ?? decision.seat) === v;
      scan(own ? rest : sv, (id, path) => after.has(id) && out.leaks.push(`${tag}: view${path} shows hidden card ${id}`), out.problems);
      // Library contents only as an unordered set.
      for (const info of sv.seats) if (info.knownLibrary.some((o, i, xs) => i > 0 && xs[i - 1].id > o.id)) out.leaks.push(`${tag}: seat ${info.seat}'s known library cards are in library order`);
      out.known += sv.seats.reduce((n, info) => n + info.knownLibrary.length + (info.seat === v ? 0 : info.hand.length), 0);
      // An id in an event may be shown if the viewer could see it before or after; never one hidden both times or gone both times.
      const hidden = (id: number) => (!pmapGet(before.objects, id) || was.has(id)) && (!pmapGet(s.objects, id) || after.has(id));
      scan(viewEvents(r.events as GameEvent[], before, s, v), (id, path) => hidden(id) && out.leaks.push(`${tag}: event${path} shows hidden card ${id}`), out.problems);
    }
    secrets = next;
  }
  out.over = s.over;
  return out;
}

describe(`hidden-card check: ${GAMES} random games, every view after every action`, { timeout: 200_000 * Math.max(1, GAMES / 1000) }, () => {
  const results: Result[] = [];
  for (let seed = 1; seed <= GAMES; seed++) {
    try {
      results.push(playAndScan(seed));
    } catch (e) {
      throw new Error(`seed ${seed}: ${(e as Error).stack}`);
    }
  }

  it("never shows any seat another player's hand, a library, or a face-down card", () => {
    const leaks = results.flatMap((r) => r.leaks);
    const views = results.reduce((n, r) => n + r.views, 0);
    console.log(`hidden-card check: ${GAMES} games, ${results.reduce((n, r) => n + r.actions, 0)} actions, ${views} views scanned, ${results.reduce((n, r) => n + r.manual, 0)} changes by hand, ${leaks.length} leaks`);
    expect(leaks.slice(0, 10)).toEqual([]);
  });

  it("puts nothing secret in any view (no generator state, card numbers or last known information)", () => {
    expect(results.flatMap((r) => r.problems).slice(0, 10)).toEqual([]);
  });

  it("does show what a seat was allowed to see (revealed and looked-at cards)", () => {
    expect(results.reduce((n, r) => n + r.known, 0)).toBeGreaterThan(1000);
    expect(results.filter((r) => r.over).length).toBeGreaterThan(GAMES / 25); // games played to the end, with players losing and leaving
  });
});

/** Seat views of one small table, checked field by field. */
describe("seat views", () => {
  it("show your own hand, a count of others', and others' decisions as 'choosing'", () => {
    const s = createGame({ seed: 3, seats: [{ deck: mixedDeck(30) }, { deck: mixedDeck(30) }], firstSeat: 0, mulligans: false }).state;
    const mine = view(s, 0);
    const theirs = view(s, 1);
    expect(mine.seats[0].hand.length).toBe(7);
    expect(mine.seats[1].hand).toEqual([]);
    expect(mine.seats[1].handCount).toBe(7);
    expect(mine.seats[0].knownLibrary).toEqual([]);
    expect(mine.decision && "options" in mine.decision).toBe(true);
    expect(theirs.decision).toEqual({ seat: 0, choosing: true });
    const spectator = view(s, null);
    expect(spectator.seats.every((x) => x.hand.length === 0)).toBe(true);
  });

  it("show a card revealed from a hand to everyone, until it moves", () => {
    let s = createGame({ seed: 3, seats: [{ deck: mixedDeck(30) }, { deck: mixedDeck(30) }], firstSeat: 0, mulligans: false }).state;
    // Get to seat 0's main phase with priority.
    while (!(s.turn.step === "main1" && s.pendingDecision?.kind === "priority")) s = step(s, s.pendingDecision!.seat, { kind: "pass" }).state;
    const card = s.zones.hand[0][0];
    s = step(s, 0, { kind: "manual", edit: { op: "reveal", object: card } }).state;
    expect(view(s, 1).seats[0].hand.map((o) => o.id)).toEqual([card]);
    const r = step(s, 0, { kind: "manual", edit: { op: "move", object: card, to: "library" } });
    expect(view(r.state, 1).seats[0].hand).toEqual([]);
    // A card put into a library from a hand is hidden; the event others see has no ids.
    const ev = viewEvents(r.events, s, r.state, 1).find((e) => e.type === "zoneChange")!;
    expect(ev.oldId).toBe(card); // they saw it revealed, so they know it left the hand
    expect(ev.newId).toBeNull();
    expect("card" in ev).toBe(false);
  });

  it("hide a face-down card's face from everyone but its controller", () => {
    let s = createGame({ seed: 3, seats: [{ deck: mixedDeck(30) }, { deck: mixedDeck(30) }], firstSeat: 0, mulligans: false }).state;
    while (!(s.turn.step === "main1" && s.pendingDecision?.kind === "priority")) s = step(s, s.pendingDecision!.seat, { kind: "pass" }).state;
    s = step(s, 0, { kind: "manual", edit: { op: "move", object: s.zones.hand[0][0], to: "battlefield", faceDown: true } }).state;
    const id = s.zones.battlefield[s.zones.battlefield.length - 1];
    expect(view(s, 1).battlefield.find((o) => o.id === id)?.name).toBeNull();
    expect(view(s, 0).battlefield.find((o) => o.id === id)?.name).not.toBeNull();
    s = step(s, 0, { kind: "manual", edit: { op: "faceUp", object: id } }).state;
    expect(view(s, 1).battlefield.find((o) => o.id === id)?.name).not.toBeNull();
  });

  it("show only the drawer which card they drew", () => {
    let s = createGame({ seed: 5, seats: [{ deck: mixedDeck(30) }, { deck: mixedDeck(30) }], firstSeat: 0, mulligans: false }).state;
    while (!(s.turn.step === "main1" && s.pendingDecision?.kind === "priority")) s = step(s, s.pendingDecision!.seat, { kind: "pass" }).state;
    const r = step(s, 0, { kind: "manual", edit: { op: "draw" } });
    const drew = (v: Seat) => viewEvents(r.events, s, r.state, v).find((e) => e.type === "draw")!;
    expect(typeof drew(0).object).toBe("number");
    expect(drew(1).object).toBeNull();
  });
});
