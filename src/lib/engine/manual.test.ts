// PR 5 gates, part 1: manual cards.
//   1. A 100-card deck with no scripts at all (the Omo test deck) plays a full game, and every card in it
//      can be cast (or played) and resolved by hand.
//   2. The manual boundary, as signed off at Gate 0 (engine-design.md section 8): a change made by hand
//      fires automated triggers and replacement effects unless "Don't apply card effects" is ticked;
//      state-based actions run after either way.
import { describe, expect, it } from "vitest";
import { castableFaces, isPermanentFace, playableLandFaces } from "./cards";
import { chars } from "./chars";
import { step } from "./engine";
import { checkInvariants } from "./invariants";
import { nextFloat, seedRng, type RngState } from "./rng";
import { createGame } from "./setup";
import { act, answer, byId, handCard, names, onField, pass, table } from "./test-helpers";
import { BEARS, COUNTER_DOUBLER, EXILE_FIELD, FOREST, ISLAND, RAVAGER, SOUL_JAR, omoManualDeck } from "./test-cards";
import { face } from "./cards";
import type { Action, CardDef, Choice, GameState, ManualEdit, ObjectId, Seat } from "./types";

const OMO = omoManualDeck();
const manual = (edit: ManualEdit, suppressTriggers = false): Action => ({ kind: "manual", edit, suppressTriggers });

/** An unscripted instant with rules text: it resolves by hand. */
const HAND_SPELL: CardDef = { oracleId: "test-hand-spell", layout: "normal", faces: [face({ name: "Hand Spell", typeLine: "Instant", manaCost: "{1}", oracleText: "Destroy target creature." })], script: null };
/** An unscripted artifact with an activated ability. */
const HAND_ROCK: CardDef = { oracleId: "test-hand-rock", layout: "normal", faces: [face({ name: "Hand Rock", typeLine: "Artifact", manaCost: "{1}", oracleText: "{T}: Draw a card." })], script: null };
const COMMANDER_BY_HAND: CardDef = { ...RAVAGER, oracleId: "test-hand-commander" };

/** Answers whatever a spell being cast asks (X = 1, auto-pay), then passes until the stack is empty, resolving by hand. */
function resolveEverything(s0: GameState): GameState {
  let s = s0;
  for (let i = 0; i < 200; i++) {
    const d = s.pendingDecision!;
    if (d.kind === "chooseX") s = answer(s, { number: 1 });
    else if (d.kind === "payCost") s = answer(s, { pay: "auto" });
    else if (d.kind === "manualResolve") s = answer(fixPT(s, d.source!), { done: true });
    else if (d.kind === "priority" && s.zones.stack.length === 0 && !s.casting) return s;
    else s = pass(s);
  }
  throw new Error("didn't settle");
}

/** A creature that would enter with toughness 0 or less gets what its words say by hand: +1/+1 counters ("enters with X"). */
function fixPT(s: GameState, id: ObjectId): GameState {
  const o = byId(s, id);
  if (o.zone !== "battlefield" || !chars(s, id).types.includes("Creature") || (chars(s, id).toughness ?? 1) > 0) return s;
  return act(s, manual({ op: "counters", on: { o: id }, counter: "+1/+1", amount: 1 }));
}

const lots = (s0: GameState): GameState => {
  let s = s0;
  for (const mana of ["G", "U", "C"] as const) s = act(s, manual({ op: "mana", mana, amount: 20 }));
  return s;
};

describe("a deck with no scripts (the Omo deck, all 100 cards manual)", () => {
  it("has 100 cards, none scripted, every one with rules text", () => {
    expect(OMO.deck.length + 1).toBe(100);
    expect([OMO.commander, ...OMO.deck].every((c) => c.script === null)).toBe(true);
    expect([OMO.commander, ...OMO.distinct].filter((c) => !c.faces[0].oracleText.trim()).map((c) => c.faces[0].name)).toEqual([]);
  });

  it("casts or plays every card, and resolves every spell by hand", () => {
    const problems: string[] = [];
    for (const card of OMO.distinct) {
      for (const faceIndex of playableLandFaces(card)) {
        const s0 = table([{ hand: [card] }, {}]);
        const s = act(s0, { kind: "playLand", object: s0.zones.hand[0][0], face: faceIndex });
        if (!s.zones.battlefield.some((id) => byId(s, id).def === card)) problems.push(`${card.faces[faceIndex].name}: not played`);
      }
      for (const faceIndex of castableFaces(card)) {
        try {
          let s = lots(table([{ hand: [card] }, {}]));
          s = act(s, { kind: "cast", object: s.zones.hand[0][0], face: faceIndex });
          const sawHand = { asked: false };
          for (let i = 0; i < 50 && (s.zones.stack.length || s.casting); i++) {
            if (s.pendingDecision?.kind === "manualResolve") sawHand.asked = true;
            s = resolveEverything(s);
          }
          const permanent = isPermanentFace(card.faces[faceIndex]);
          const where = permanent ? s.zones.battlefield : s.zones.graveyard[0];
          if (!where.some((id) => byId(s, id).def === card)) problems.push(`${card.faces[faceIndex].name}: ended in the wrong zone`);
          if (!permanent && !sawHand.asked && !s.zones.graveyard[0].length) problems.push(`${card.faces[faceIndex].name}: never resolved by hand`);
        } catch (e) {
          problems.push(`${card.faces[faceIndex].name}: ${(e as Error).message}`);
        }
      }
    }
    // The commander, from the command zone.
    let s = lots(table([{ commanders: [OMO.commander] }, {}]));
    s = act(s, { kind: "cast", object: s.zones.command[0] });
    s = resolveEverything(s);
    if (!s.zones.battlefield.some((id) => byId(s, id).def === OMO.commander)) problems.push("Omo: not cast from the command zone");
    expect(problems).toEqual([]);
  });

  it("plays a full 4-player game to the end, every card manual", () => {
    const { s, actions, byHand, casts } = playOmoGame(7);
    expect(checkInvariants(s)).toEqual([]);
    expect(s.over).toBe(true);
    expect(s.winner).not.toBeNull();
    console.log(`Omo manual game: ${actions} actions, ${casts} spells cast, ${byHand} changes by hand, turn ${s.turn.number}, winner seat ${s.winner}; losses: ${s.seatOrder.map((x) => s.seats[x].lossReason).join("; ")}`);
    expect(casts).toBeGreaterThan(20);
    expect(byHand).toBeGreaterThan(50);
  });
});

/**
 * A simple player for a deck that is all manual cards: plays a land, taps everything for mana by hand,
 * casts the biggest spell it can, does a plausible version of each card's words by hand, and attacks
 * the next player with everything.
 */
function playOmoGame(seed: number) {
  const seats = Array.from({ length: 4 }, () => ({ deck: OMO.deck, commanders: [OMO.commander], commanderAlways: true }));
  let s = createGame({ seed, seats, table: { mode: "private" } }).state;
  let rng: RngState = seedRng(`omo-${seed}`);
  let actions = 0;
  let byHand = 0;
  let casts = 0;
  let tried = new Set<string>();
  const send = (seat: Seat, action: Action) => {
    const r = step(s, seat, action);
    if (r.error) throw new Error(`refused: ${r.error} (${JSON.stringify(action)}) at turn ${s.turn.number}`);
    s = r.state;
    actions++;
    if (action.kind === "manual") byHand++;
    casts += r.events.filter((e) => e.type === "cast").length;
  };
  const coin = () => {
    let f: number;
    [f, rng] = nextFloat(rng);
    return f;
  };
  const opponentsCreatures = (seat: Seat) => s.zones.battlefield.filter((id) => chars(s, id).controller !== seat && chars(s, id).types.includes("Creature"));
  while (!s.over && actions < 40_000) {
    const d = s.pendingDecision!;
    const seat = d.seat;
    if (d.kind === "manualResolve") {
      const o = byId(s, d.source!);
      const text = o.ability ? "" : o.def.faces[o.castInfo?.face ?? 0].oracleText;
      if (o.zone === "battlefield" && chars(s, o.id).types.includes("Creature") && (chars(s, o.id).toughness ?? 1) <= 0) {
        const lands = s.zones.battlefield.filter((id) => chars(s, id).controller === seat && chars(s, id).types.includes("Land")).length;
        send(seat, manual({ op: "pt", object: o.id, power: lands, toughness: Math.max(1, lands), mode: "set" }));
      }
      if (/draw/i.test(text)) send(seat, manual({ op: "draw", count: 1 }));
      if (/(destroy|exile) (target|x target)/i.test(text)) {
        const victims = opponentsCreatures(seat);
        if (victims.length) send(seat, manual({ op: "move", object: victims[Math.floor(coin() * victims.length)], to: "graveyard" }));
      }
      if (/search your library for/i.test(text)) {
        send(seat, manual({ op: "search" }));
        const land = s.zones.library[seat].find((id) => byId(s, id).def.faces[0].types.includes("Land"));
        if (land !== undefined) send(seat, manual({ op: "move", object: land, to: "battlefield", tapped: true }));
        send(seat, manual({ op: "shuffle" }));
      }
      send(seat, { kind: "answer", decision: d.id, choice: { done: true } });
      continue;
    }
    if (d.kind === "declareAttackers") {
      const living = s.seatOrder.filter((x) => !s.seats[x].lost && x !== seat);
      const target = living[0];
      send(seat, { kind: "answer", decision: d.id, choice: { attacks: (d.candidates ?? []).map((attacker) => ({ attacker, target: { p: target } })) } });
      continue;
    }
    if (d.kind === "chooseX") {
      send(seat, { kind: "answer", decision: d.id, choice: { number: Math.max(0, Math.min(3, Math.floor(s.seats[seat].pool.G / 2))) } });
      continue;
    }
    if (d.kind === "payCost") {
      send(seat, { kind: "answer", decision: d.id, choice: { pay: "auto" } });
      continue;
    }
    if (d.kind !== "priority") {
      send(seat, { kind: "answer", decision: d.id, choice: d.default ?? defaultFor(d.kind, d.candidates, d.min) });
      continue;
    }
    // Priority. Only the active player does things, in a main phase with an empty stack.
    const main = (s.turn.step === "main1" || s.turn.step === "main2") && s.turn.activeSeat === seat && s.zones.stack.length === 0;
    if (!main) {
      tried = new Set();
      send(seat, { kind: "pass" });
      continue;
    }
    const land = d.options.find((o) => o.kind === "playLand");
    if (land) {
      send(seat, land);
      continue;
    }
    // Tap every untapped land and rock by hand for mana (lands make G or U at random, rocks C).
    const untapped = s.zones.battlefield.filter((id) => chars(s, id).controller === seat && !byId(s, id).status.tapped && !chars(s, id).types.includes("Creature") && (chars(s, id).types.includes("Land") || /add/i.test(byId(s, id).def.faces[0].oracleText)));
    if (untapped.length) {
      for (const id of untapped) {
        send(seat, manual({ op: "tap", object: id, tapped: true }));
        send(seat, manual({ op: "mana", mana: chars(s, id).types.includes("Land") ? (coin() < 0.5 ? "G" : "U") : "C", amount: 1 }));
      }
      continue;
    }
    const pool = s.seats[seat].pool;
    const total = pool.W + pool.U + pool.B + pool.R + pool.G + pool.C;
    const casts0 = d.options.filter((o): o is Extract<Action, { kind: "cast" }> => o.kind === "cast" && !tried.has(JSON.stringify(o)));
    const cost = (o: Extract<Action, { kind: "cast" }>) => {
      const ob = byId(s, o.object);
      return ob.def.faces[o.face ?? 0].manaCost?.length ?? 0;
    };
    const affordable = casts0.filter((o) => {
      const mv = chars(s, o.object).manaValue;
      return mv <= total;
    });
    if (affordable.length) {
      const pick = affordable.sort((a, b) => cost(b) - cost(a))[0];
      tried.add(JSON.stringify(pick));
      send(seat, pick);
      continue;
    }
    tried = new Set();
    send(seat, { kind: "pass" });
  }
  return { s, actions, byHand, casts };
}

function defaultFor(kind: string, candidates: ObjectId[] | undefined, min: number | undefined): Choice {
  if (kind === "chooseObjects" || kind === "bottomCards" || kind === "legendRule") return { objects: (candidates ?? []).slice(0, min ?? 0) };
  if (kind === "declareBlockers") return { blocks: [] };
  if (kind === "orderTriggers") return { order: [] };
  return { yes: false };
}

// ---------------------------------------------------------------- the manual boundary

describe("the manual boundary (Gate 0: card effects apply unless 'Don't apply card effects' is ticked)", () => {
  const killBears = (suppress: boolean, extra: CardDef[]) => {
    const s0 = table([{ battlefield: [BEARS, ...extra] }, {}]);
    return act(s0, manual({ op: "move", object: onField(s0, "Grizzly Bears", 0), to: "graveyard" }, suppress));
  };

  it("a creature moved to the graveyard by hand dies: a dies trigger fires", () => {
    const s = killBears(false, [SOUL_JAR]);
    expect(names(s, s.zones.graveyard[0])).toEqual(["Grizzly Bears"]);
    expect(s.zones.stack.map((id) => byId(s, id).ability?.trigger !== undefined)).toEqual([true]); // Soul Jar's trigger is on the stack
  });

  it("with 'Don't apply card effects', the same move fires nothing", () => {
    const s = killBears(true, [SOUL_JAR]);
    expect(names(s, s.zones.graveyard[0])).toEqual(["Grizzly Bears"]);
    expect(s.zones.stack).toEqual([]);
    expect(s.pendingTriggers).toEqual([]);
  });

  it("a replacement effect applies to a move by hand (Rest in Peace style), unless ticked", () => {
    const on = killBears(false, [EXILE_FIELD]);
    expect(names(on, on.zones.exile)).toEqual(["Grizzly Bears"]);
    const off = killBears(true, [EXILE_FIELD]);
    expect(names(off, off.zones.graveyard[0])).toEqual(["Grizzly Bears"]);
  });

  it("counters put on by hand are doubled by a replacement effect, unless ticked", () => {
    const s0 = table([{ battlefield: [BEARS, COUNTER_DOUBLER] }, {}]);
    const bears = onField(s0, "Grizzly Bears", 0);
    expect(byId(act(s0, manual({ op: "counters", on: { o: bears }, counter: "+1/+1", amount: 1 })), bears).counters["+1/+1"]).toBe(2);
    expect(byId(act(s0, manual({ op: "counters", on: { o: bears }, counter: "+1/+1", amount: 1 }, true)), bears).counters["+1/+1"]).toBe(1);
  });

  it("state-based actions run after a change by hand either way, and their own events trigger as usual", () => {
    for (const suppress of [false, true]) {
      const s0 = table([{ battlefield: [BEARS, SOUL_JAR] }, {}]);
      const s = act(s0, manual({ op: "counters", on: { o: onField(s0, "Grizzly Bears", 0) }, counter: "-1/-1", amount: 2 }, suppress));
      expect(names(s, s.zones.graveyard[0])).toEqual(["Grizzly Bears"]); // 704.5f: toughness 0
      expect(s.zones.stack.length).toBe(1); // the death was a state-based action, not the change by hand
    }
    // 704.5a: life set to 0 by hand loses the game at once.
    const s1 = table([{}, {}, {}]);
    const s2 = act(s1, manual({ op: "life", seat: 2, amount: -40 }, true));
    expect(s2.seats[2].lost).toBe(true);
  });

  it("a commander put into a graveyard by hand is offered the command zone (903.9a), ticked or not", () => {
    for (const suppress of [false, true]) {
      let s = table([{ commanders: [COMMANDER_BY_HAND] }, {}]);
      s = lots(s);
      s = act(s, { kind: "cast", object: s.zones.command[0] });
      s = resolveEverything(s);
      const cmd = onField(s, "Ravager of the Wilds", 0);
      s = act(s, manual({ op: "move", object: cmd, to: "graveyard" }, suppress));
      expect(s.pendingDecision?.kind).toBe("commanderToCommandZone");
      s = answer(s, { yes: true });
      expect(names(s, s.zones.command)).toEqual(["Ravager of the Wilds"]);
    }
  });

  it("an unscripted spell with rules text resolves by hand; triggers from the changes wait until it's done", () => {
    let s = table([{ hand: [HAND_SPELL], battlefield: [FOREST] }, { battlefield: [BEARS, SOUL_JAR] }]);
    s = act(s, { kind: "cast", object: handCard(s, 0, "Hand Spell") });
    s = answer(s, { pay: "auto" });
    s = pass(pass(s));
    expect(s.pendingDecision?.kind).toBe("manualResolve");
    expect(s.pendingDecision?.seat).toBe(0);
    // The other player can't touch anything meanwhile, and a strict table never allows changes by hand.
    expect(step(s, 1, manual({ op: "draw" })).error).toMatch(/deciding/);
    s = act(s, manual({ op: "move", object: onField(s, "Grizzly Bears", 1), to: "graveyard" }));
    expect(s.pendingDecision?.kind).toBe("manualResolve"); // nothing goes on the stack mid-resolution
    expect(s.pendingTriggers.length).toBe(1);
    s = answer(s, { done: true });
    expect(names(s, s.zones.graveyard[0])).toEqual(["Hand Spell"]);
    expect(s.zones.stack.length).toBe(1); // Soul Jar's trigger, now on the stack
  });

  it("an ability of a manual card goes on the stack by hand and resolves by hand", () => {
    let s = table([{ battlefield: [HAND_ROCK] }, {}]);
    const rock = onField(s, "Hand Rock", 0);
    s = act(s, manual({ op: "tap", object: rock, tapped: true }));
    s = act(s, manual({ op: "ability", object: rock, text: "Draw a card." }));
    expect(byId(s, s.zones.stack[0]).ability?.manual).toBe("Draw a card.");
    s = pass(pass(s));
    expect(s.pendingDecision?.kind).toBe("manualResolve");
    const hand = s.zones.hand[0].length;
    s = act(s, manual({ op: "draw" }));
    s = answer(s, { done: true });
    expect(s.zones.hand[0].length).toBe(hand + 1);
    expect(s.zones.stack).toEqual([]);
  });

  it("mana can be added by hand while paying for a spell; other changes wait", () => {
    let s = table([{ hand: [HAND_SPELL] }, {}]);
    s = act(s, { kind: "cast", object: handCard(s, 0, "Hand Spell") });
    expect(s.pendingDecision?.kind).toBe("payCost");
    expect(step(s, 0, manual({ op: "draw" })).error).toMatch(/only mana and tapping/);
    s = act(s, manual({ op: "mana", mana: "C", amount: 1 }));
    s = answer(s, { pay: "pool" });
    expect(s.zones.stack.length).toBe(1);
  });

  it("refuses at strict tables, for hidden cards (with the same words as a card that doesn't exist), and bad input", () => {
    const strict = table([{ battlefield: [BEARS] }, {}], { table: { mode: "strict", startingHand: 0 } });
    expect(step(strict, 0, manual({ op: "draw" })).error).toMatch(/100% by the rules/);
    const s = table([{ hand: [BEARS] }, { hand: [BEARS, ISLAND] }]);
    const hidden = step(s, 0, manual({ op: "move", object: s.zones.hand[1][0], to: "graveyard" })).error;
    const missing = step(s, 0, manual({ op: "move", object: 99_999, to: "graveyard" })).error;
    expect(hidden).toBe(missing); // a refusal never tells you whether a hidden card exists
    expect(step(s, 0, manual({ op: "move", object: s.zones.library[0][0], to: "hand" })).error).toBe(missing); // your own library is hidden too
    expect(step(s, 0, { kind: "manual", edit: null as unknown as ManualEdit }).error).toMatch(/say what/);
    expect(step(s, 0, manual({ op: "mana", mana: "X" as never, amount: 1 })).error).toMatch(/W, U, B/);
    expect(step(s, 0, manual({ op: "counters", on: { p: 1 }, counter: "poison", amount: 0 })).error).toMatch(/amount/);
  });

  it("searching a library by hand shows it to the searcher only, until a shuffle", () => {
    let s = table([{}, {}]);
    s = act(s, manual({ op: "search" }));
    const lib = s.zones.library[0];
    expect(lib.every((id) => byId(s, id).knownTo?.includes(0))).toBe(true);
    const found = lib[0];
    s = act(s, manual({ op: "move", object: found, to: "hand" }));
    s = act(s, manual({ op: "shuffle" }));
    expect(s.zones.library[0].every((id) => !byId(s, id).knownTo)).toBe(true);
  });

  it("gives control by hand with a layer 2 effect, which ends if the player who made it leaves (800.4a)", () => {
    let s = table([{}, { battlefield: [BEARS] }, {}]);
    const bears = onField(s, "Grizzly Bears", 1);
    s = act(s, manual({ op: "control", object: bears, to: 0 }));
    expect(chars(s, bears).controller).toBe(0);
    s = act(s, { kind: "concede" }, 0);
    expect(chars(s, bears).controller).toBe(1);
  });
});
