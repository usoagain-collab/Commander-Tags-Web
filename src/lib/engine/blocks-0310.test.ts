// Engine 0.31.0: controlling another player (724: during their next turn, and while they search their library),
// secret simultaneous numbers, Rooms (709.5: doors, unlocking as a special action, 116.2m) and preparation cards
// (723: the prepare spell's copy in exile). Small test cards, so each test checks the feature itself.

import { describe, expect, it } from "vitest";
import { face } from "./cards";
import { step } from "./engine";
import { checkInvariants } from "./invariants";
import { cardPool, runScenario, type Scenario } from "./lang/scenario";
import { decider } from "./player-control";
import { pmapGet } from "./pmap";
import * as TC from "./test-cards";
import { scripted } from "./test-cards";
import { view } from "./views";
import type { Action, CardDef, GameEvent, GameState, Seat } from "./types";

const trig = (when: Record<string, unknown>, effect: Record<string, unknown>[], extra: Record<string, unknown> = {}) => ({ kind: "triggered", when, effect, ...extra });
const spell = (effect: Record<string, unknown>[], extra: Record<string, unknown> = {}) => ({ kind: "spell", effect, ...extra });
const stat = (effects: Record<string, unknown>[]) => ({ kind: "static", effects });
const atOpponent = { targets: [{ id: "t", select: { kind: "player", player: "opponent" } }] };

const room: CardDef = {
  oracleId: "test-room",
  layout: "split",
  faces: [face({ name: "Test Parlor", typeLine: "Enchantment — Room", manaCost: "{1}" }), face({ name: "Test Vault", typeLine: "Enchantment — Room", manaCost: "{2}" })],
  script: {
    schema: "dg-card/1",
    oracleId: "test-room",
    name: "Test Parlor // Test Vault",
    faces: [
      { abilities: [trig({ event: "unlocksDoor", object: "self", door: 0 }, [{ gainLife: 2 }])] },
      { abilities: [trig({ event: "unlocksDoor", object: "self", door: 1 }, [{ gainLife: 5 }]), stat([{ continuous: { affects: { select: { type: "creature", controller: "you" } }, do: { modifyPT: [1, 1] } } }])] },
    ],
  } as unknown as CardDef["script"],
};

const scholar: CardDef = {
  oracleId: "test-scholar",
  layout: "prepare",
  faces: [face({ name: "Test Scholar", typeLine: "Creature — Human Wizard", manaCost: "{1}", power: "1", toughness: "1" }), face({ name: "Test Lesson", typeLine: "Sorcery", manaCost: "{1}" })],
  script: {
    schema: "dg-card/1",
    oracleId: "test-scholar",
    name: "Test Scholar // Test Lesson",
    faces: [{ abilities: [{ kind: "activated", cost: ["{0}"], effect: [{ prepare: "self" }] }, { kind: "activated", cost: ["{0}"], effect: [{ unprepare: "self" }] }] }, { abilities: [spell([{ gainLife: 3 }])] }],
  } as unknown as CardDef["script"],
};

const TEST_CARDS: CardDef[] = [
  // 724.1: "Gain control of target opponent during that player's next turn" (Mindslaver, Emrakul)
  scripted("Test Mindslave", "Sorcery", "{0}", [spell([{ controlPlayer: { player: "$t" } }], atOpponent)]),
  scripted("Test Long Slave", "Sorcery", "{0}", [spell([{ controlPlayer: { player: "$t", extraTurnAfter: true } }], atOpponent)]),
  scripted("Test Self Slave", "Sorcery", "{0}", [spell([{ controlPlayer: { player: "you" } }])]),
  // 724.2: "You control your opponents while they're searching their libraries" and they exile what they find
  scripted("Test Agent", "Creature — Human Rogue", "{0}", [stat([{ ruleEffect: { controlSearches: "opponents" } }, { ruleEffect: { exileFound: "opponents" } }, { permission: { from: "exile", linked: "found", what: "cards", anyOwner: true, anyColor: true } }])], "3/2"),
  scripted("Test Tutor", "Sorcery", "{0}", [spell([{ search: { select: { kind: "card" }, as: "c" } }, { move: { objects: "$c", to: "hand" } }, { shuffle: "you" }])]),
  scripted("Test Snoop", "Sorcery", "{0}", [spell([{ search: { player: "$t", searcher: "you", select: { kind: "card" }, as: "c" } }, { move: { objects: "$c", to: "graveyard" } }], atOpponent)]),
  // secret simultaneous numbers (Wheel of Misfortune)
  scripted("Test Wheel", "Sorcery", "{0}", [
    spell([
      { secretNumber: { highest: "h", lowest: "l", highestPlayers: "top", notLowestPlayers: "rest" } },
      { forEach: { player: "$top", as: "p", do: [{ loseLife: { amount: "$h", player: "$p" } }] } },
      { forEach: { player: "$rest", as: "p", do: [{ draw: { amount: 1, player: "$p" } }] } },
    ]),
  ]),
  scripted("Test Blink", "Instant", "{0}", [spell([{ exile: { objects: "$t", as: "e" } }, { returnToBattlefield: { object: "$e" } }], { targets: [{ id: "t", select: { kind: "permanent" } }] })]),
  scripted("Test Unmake", "Instant", "{0}", [spell([{ destroy: "$t" }], { targets: [{ id: "t", select: { kind: "permanent" } }] })]),
  room,
  scholar,
];

const FILLER: CardDef[] = [TC.PLAINS, TC.ISLAND, TC.FOREST, TC.SWAMP, TC.MOUNTAIN, TC.BEARS, TC.HILL_GIANT];
const pool = cardPool([...FILLER, ...TEST_CARDS]);

function run(name: string, sc: Omit<Scenario, "name">, more?: (s: GameState) => void) {
  it(name, () => {
    const r = runScenario(pool, { name, ...sc });
    expect(r.failures).toEqual([]);
    more?.(r.state);
  });
}

/** Builds a table with the scenario runner, then hands the state back for steps sent by hand. */
function setup(sc: Omit<Scenario, "name">): GameState {
  const r = runScenario(pool, { name: "setup", ...sc });
  expect(r.failures).toEqual([]);
  return r.state;
}

/** Sends one action that must be accepted, checking invariants. */
function send(s: GameState, seat: Seat, action: Action): { s: GameState; events: GameEvent[] } {
  const r = step(s, seat, action);
  if (r.error) throw new Error(`refused: ${r.error}`);
  expect(checkInvariants(r.state)).toEqual([]);
  return { s: r.state, events: r.events };
}

/** Passes (as whoever decides) until the predicate holds. */
function until(s0: GameState, done: (s: GameState) => boolean, limit = 300): GameState {
  let s = s0;
  for (let i = 0; i < limit && !done(s); i++) {
    const d = s.pendingDecision!;
    const action: Action = d.kind === "priority" ? { kind: "pass" } : { kind: "answer", decision: d.id, choice: d.default! };
    s = send(s, decider(d), action).s;
  }
  if (!done(s)) throw new Error("until gave up");
  return s;
}

const main1Of = (seat: Seat) => (s: GameState) => s.turn.activeSeat === seat && s.turn.step === "main1" && s.pendingDecision?.kind === "priority" && s.pendingDecision.seat === seat;

describe("724.1, 724.5: controlling a player during their next turn", () => {
  const slaved = () =>
    setup({
      setup: { seats: [{ hand: ["Test Mindslave"] }, { hand: ["Grizzly Bears"], battlefield: ["Forest", "Forest"] }] },
      do: [{ cast: "Test Mindslave" }, { targets: ["player:1"] }, { resolve: true }],
    });

  it("waits until that player's next turn, then the controller makes every one of their choices", () => {
    let s = slaved();
    expect(s.playerControl?.length).toBe(1);
    expect(s.playerControl![0].turn).toBeUndefined(); // 724.1b: not yet
    s = until(s, main1Of(1));
    expect(s.pendingDecision!.seat).toBe(1); // still seat 1's own decision (724.3)
    expect(s.pendingDecision!.by).toBe(0);
    // seat 1 can't act for itself; seat 0 acts as seat 1
    const refused = step(s, 1, { kind: "pass" });
    expect(refused.error).toMatch(/724\.5/);
    expect(refused.state).toBe(s);
    const bears = s.zones.hand[1][0];
    s = send(s, 0, { kind: "cast", object: bears }).s;
    while (s.pendingDecision?.kind === "payCost") s = send(s, 0, { kind: "answer", decision: s.pendingDecision.id, choice: { pay: "auto" } }).s;
    s = until(s, (x) => x.zones.stack.length === 0);
    // the creature is seat 1's: control of a player changes who decides, not who controls objects (724.3)
    expect(view(s, 1).battlefield.find((o) => o.name === "Grizzly Bears")?.controller).toBe(1);
  });

  it("724.4: the controller sees the controlled player's hand and decision; the controlled player sees 'choosing'", () => {
    let s = slaved();
    s = until(s, main1Of(1));
    const v0 = view(s, 0);
    expect(v0.seats[1].hand.map((o) => o.name)).toContain("Grizzly Bears");
    expect(v0.decision && "options" in v0.decision).toBe(true);
    expect(view(s, 1).decision).toEqual({ seat: 1, choosing: true });
    expect(view(s, null).seats[1].hand).toEqual([]);
  });

  it("724.6: the controlled player can still concede", () => {
    let s = slaved();
    s = until(s, main1Of(1));
    s = send(s, 1, { kind: "concede" }).s;
    expect(s.seats[1].lost).toBe(true);
  });

  it("ends as the next turn begins, and only that one turn is controlled", () => {
    let s = slaved();
    s = until(s, main1Of(1));
    let ended = false;
    while (!(s.turn.activeSeat === 0 && s.turn.step === "upkeep")) {
      const d = s.pendingDecision!;
      const r = send(s, decider(d), d.kind === "priority" ? { kind: "pass" } : { kind: "answer", decision: d.id, choice: d.default! });
      if (r.events.some((e) => e.type === "playerControlEnded")) ended = true;
      s = r.s;
    }
    expect(ended).toBe(true);
    expect(s.playerControl).toBeUndefined();
    s = until(s, main1Of(1));
    expect(s.pendingDecision!.by).toBeUndefined();
  });

  run("724.9: controlling yourself changes nothing", {
    setup: { seats: [{ hand: ["Test Self Slave"] }, {}] },
    do: [{ cast: "Test Self Slave" }, { resolve: true }],
    expect: [{ noEvent: "playerControlled" }],
  }, (s) => expect(s.playerControl).toBeUndefined());

  it("724.1a: of two effects on the same player, the later one wins", () => {
    let s = setup({
      setup: { seats: [{ hand: ["Test Mindslave"] }, {}, { hand: ["Test Mindslave"] }] },
      do: [{ cast: "Test Mindslave" }, { targets: ["player:2"] }, { resolve: true }],
    });
    s = until(s, main1Of(2));
    const card = s.zones.hand[2].find((id) => view(s, 2).seats[2].hand.some((o) => o.id === id && o.name === "Test Mindslave"))!;
    // seat 0 controls seat 2 this turn, and seat 0 casts seat 2's Mindslaver on seat 1 (seat 2 controls it)
    s = send(s, 0, { kind: "cast", object: card }).s;
    while (s.pendingDecision?.kind !== "priority") {
      const d = s.pendingDecision!;
      const choice = d.kind === "chooseTargets" ? { targets: [{ p: 1 }] } : d.default!;
      s = send(s, decider(d), { kind: "answer", decision: d.id, choice } as Action).s;
    }
    s = until(s, (x) => x.zones.stack.length === 0);
    expect(s.playerControl?.some((c) => c.controller === 2 && c.player === 1 && c.turn === undefined)).toBe(true);
    s = until(s, main1Of(1));
    expect(s.pendingDecision!.by).toBe(2);
  });

  it("extraTurnAfter: after the controlled turn, that player takes an extra turn of their own", () => {
    let s = setup({
      setup: { seats: [{ hand: ["Test Long Slave"] }, {}] },
      do: [{ cast: "Test Long Slave" }, { targets: ["player:1"] }, { resolve: true }],
    });
    s = until(s, main1Of(1));
    expect(s.turn.number).toBe(2);
    expect(s.pendingDecision!.by).toBe(0);
    s = until(s, (x) => x.turn.number === 3 && x.turn.step === "main1" && x.pendingDecision?.kind === "priority");
    expect(s.turn.activeSeat).toBe(1);
    expect(s.pendingDecision!.by).toBeUndefined();
  });
});

describe("724.2: controlling a player while they search their library", () => {
  const searching = () =>
    setup({
      setup: { seats: [{ battlefield: ["Test Agent"] }, { hand: ["Test Tutor"], library: ["Island", "Hill Giant", "Island"] }], active: 1 },
      do: [{ cast: "Test Tutor" }, { resolve: true }],
    });

  it("the search decision goes to the Agent's controller, and only that decision", () => {
    const s = searching();
    const d = s.pendingDecision!;
    expect(d.purpose).toBe("search");
    expect(d.seat).toBe(1);
    expect(d.by).toBe(0);
    expect(d.library).toBe(1);
    expect(step(s, 1, { kind: "answer", decision: d.id, choice: { objects: [] } }).error).toMatch(/724\.5/);
    // the controller sees the cards to choose from; a third viewer doesn't
    expect(view(s, 0).decision && "candidates" in view(s, 0).decision!).toBe(true);
    const giant = d.candidates!.find((id) => pmapGet(s.objects, id)!.def.faces[0].name === "Hill Giant");
    expect(giant).toBeDefined();
    const after = send(s, 0, { kind: "answer", decision: d.id, choice: { objects: [giant!] } }).s;
    expect(after.pendingDecision?.by).toBeUndefined();
  });

  run("the card found is exiled instead of reaching the hand, and the Agent's controller may cast it with any mana", {
    setup: { seats: [{ battlefield: ["Test Agent", "Swamp", "Swamp", "Swamp", "Swamp"] }, { hand: ["Test Tutor"], library: ["Island", "Hill Giant", "Island"] }], active: 1 },
    do: [{ cast: "Test Tutor" }, { resolve: true }, { choose: ["Hill Giant"] }, { check: [{ zone: "exile", has: ["Hill Giant"] }, { handSize: 0, seat: 1 }] }, { passTo: { seat: 0, step: "main1" } }, { cast: "Hill Giant@1" }, { resolve: true }],
    expect: [{ zone: "battlefield", seat: 0, has: ["Hill Giant"] }, { chars: "Hill Giant", controller: 0 }],
  });

  run("the Agent's own controller searches normally", {
    setup: { seats: [{ hand: ["Test Tutor"], battlefield: ["Test Agent"], library: ["Island", "Hill Giant", "Island"] }, {}] },
    do: [{ cast: "Test Tutor" }, { resolve: true }, { check: [{ decision: "chooseObjects", purpose: "search", seat: 0 }] }, { choose: ["Hill Giant"] }],
    expect: [{ zone: "hand", seat: 0, has: ["Hill Giant"] }, { zone: "exile", count: 0 }],
  });

  it("a search of another player's library by its controller isn't the opponent searching their own library", () => {
    const s = setup({
      setup: { seats: [{ battlefield: ["Test Agent"], library: ["Hill Giant"] }, { hand: ["Test Snoop"] }], active: 1 },
      do: [{ cast: "Test Snoop" }, { targets: ["player:0"] }, { resolve: true }],
    });
    expect(s.pendingDecision!.purpose).toBe("search");
    expect(s.pendingDecision!.seat).toBe(1);
    expect(s.pendingDecision!.by).toBeUndefined();
  });
});

describe("secret simultaneous numbers", () => {
  it("each player chooses in turn, nobody sees another's number until all are revealed at once", () => {
    let s = setup({ setup: { seats: [{ hand: ["Test Wheel"] }, {}, {}] }, do: [{ cast: "Test Wheel" }, { resolve: true }] });
    const first = s.pendingDecision!;
    expect(first.kind).toBe("chooseNumber");
    expect(first.purpose).toBe("secret");
    expect(first.secret).toBe(true);
    expect(first.seat).toBe(0);
    expect(view(s, 1).decision).toEqual({ seat: 0, choosing: true });
    let r = send(s, 0, { kind: "answer", decision: first.id, choice: { number: 4 } });
    // no event and no view shows seat 0's number yet
    expect(r.events.some((e) => e.type === "numbersRevealed")).toBe(false);
    expect(JSON.stringify(view(r.s, 1))).not.toContain('"number":4');
    expect(r.s.pendingDecision!.seat).toBe(1);
    s = r.s;
    s = send(s, 1, { kind: "answer", decision: s.pendingDecision!.id, choice: { number: 1 } }).s;
    r = send(s, 2, { kind: "answer", decision: s.pendingDecision!.id, choice: { number: 4 } });
    const shown = r.events.find((e) => e.type === "numbersRevealed");
    expect(shown).toEqual({ type: "numbersRevealed", numbers: [{ seat: 0, number: 4 }, { seat: 1, number: 1 }, { seat: 2, number: 4 }] });
    // seats 0 and 2 revealed the highest (4) and lose 4; both didn't reveal the lowest and draw
    expect(r.s.seats[0].life).toBe(36);
    expect(r.s.seats[2].life).toBe(36);
    expect(r.s.seats[1].life).toBe(40);
  });

  run("everyone choosing the same number is both highest and lowest", {
    setup: { seats: [{ hand: ["Test Wheel"] }, {}] },
    do: [{ cast: "Test Wheel" }, { resolve: true }, { number: 2 }, { number: 2 }],
    expect: [{ life: [38, 38] }, { handSize: 0, seat: 0 }],
  });

  it("refuses a negative number", () => {
    const s = setup({ setup: { seats: [{ hand: ["Test Wheel"] }, {}] }, do: [{ cast: "Test Wheel" }, { resolve: true }] });
    expect(step(s, 0, { kind: "answer", decision: s.pendingDecision!.id, choice: { number: -1 } }).error).toMatch(/whole number/);
  });
});

describe("709.5: Rooms", () => {
  run("casting a half: the Room enters with that door unlocked, which triggers 'When you unlock this door'", {
    setup: { seats: [{ hand: ["Test Parlor // Test Vault"], battlefield: ["Forest"] }, {}] },
    do: [{ cast: "Test Parlor" }, { resolve: true }, { check: [{ event: "unlocked" }, { stack: 1 }] }, { resolve: true }],
    expect: [{ life: [42, 40] }, { chars: "Test Parlor // Test Vault", name: "Test Parlor", manaValue: 1 }],
  });

  run("a locked door's abilities don't work; unlocking it is a special action that pays its mana cost", {
    setup: { seats: [{ hand: ["Test Parlor // Test Vault"], battlefield: ["Forest", "Forest", "Forest", "Grizzly Bears"] }, {}] },
    do: [
      { cast: "Test Parlor" },
      { resolve: true },
      { resolve: true },
      { check: [{ chars: "Grizzly Bears", power: 2 }] },
      { special: "unlockRoom", card: "Test Parlor // Test Vault", door: 1 },
      { check: [{ stack: 1 }, { chars: "Grizzly Bears", power: 3 }] },
      { resolve: true },
    ],
    expect: [{ life: [47, 40] }, { chars: "Test Parlor // Test Vault", name: "Test Parlor // Test Vault", manaValue: 3 }, { tapped: "Forest" }],
  });

  run("an unlocked door can't be unlocked again, and doors unlock only at sorcery speed", {
    setup: { seats: [{ hand: ["Test Parlor // Test Vault"], battlefield: ["Forest", "Forest", "Forest"] }, {}] },
    do: [
      { cast: "Test Parlor" },
      { resolve: true },
      // its unlock trigger is on the stack: not sorcery speed
      { refused: { special: "unlockRoom", card: "Test Parlor // Test Vault", door: 1 } },
      { resolve: true },
      { refused: { special: "unlockRoom", card: "Test Parlor // Test Vault", door: 0 } },
    ],
    expect: [{ life: [42, 40] }],
  });

  run("a Room put onto the battlefield without being cast has every door locked: no name, no abilities, mana value 0", {
    setup: { seats: [{ battlefield: ["Test Parlor // Test Vault", "Grizzly Bears"] }, {}] },
    expect: [{ chars: "Test Parlor // Test Vault", name: "", manaValue: 0, abilities: 0, types: ["Enchantment"], subtypes: ["Room"] }, { chars: "Grizzly Bears", power: 2 }],
  });

  run("a Room that leaves and comes back has its doors locked again (it is a new object, 400.7)", {
    setup: { seats: [{ hand: ["Test Parlor // Test Vault", "Test Blink"], battlefield: ["Forest"] }, {}] },
    do: [{ cast: "Test Parlor" }, { resolve: true }, { resolve: true }, { cast: "Test Blink" }, { targets: ["Test Parlor // Test Vault"] }, { resolve: true }],
    expect: [{ chars: "Test Parlor // Test Vault", name: "" }, { life: [42, 40] }, { stack: 0 }],
  });

  it("the unlock action is offered with priority in a main phase, door by door", () => {
    const s = setup({ setup: { seats: [{ hand: ["Test Parlor // Test Vault"], battlefield: ["Forest", "Forest", "Forest"] }, {}] }, do: [{ cast: "Test Parlor" }, { resolve: true }, { resolve: true }] });
    const d = s.pendingDecision!;
    const unlocks = d.options.filter((o) => o.kind === "special" && o.special === "unlockRoom");
    expect(unlocks.map((o) => (o as { door?: number }).door)).toEqual([1]);
  });
});

describe("723: preparation cards", () => {
  run("becoming prepared makes a copy of the prepare spell in exile; casting it unprepares the permanent", {
    setup: { seats: [{ battlefield: ["Test Scholar // Test Lesson", "Forest"] }, {}] },
    do: [
      { activate: "Test Scholar // Test Lesson", ability: 0 },
      { resolve: true },
      { check: [{ zone: "exile", has: ["Test Lesson"] }, { event: "prepared" }] },
      { cast: "Test Lesson" },
      { check: [{ zone: "exile", count: 0 }] },
      { resolve: true },
    ],
    expect: [{ life: [43, 40] }, { zone: "graveyard", seat: 0, count: 0 }, { zone: "exile", count: 0 }],
  });

  run("a prepared permanent can't become prepared again (one copy only)", {
    setup: { seats: [{ battlefield: ["Test Scholar // Test Lesson"] }, {}] },
    do: [{ activate: "Test Scholar // Test Lesson", ability: 0 }, { resolve: true }, { activate: "Test Scholar // Test Lesson", ability: 0 }, { resolve: true }],
    expect: [{ zone: "exile", count: 1 }],
  });

  run("the copy ceases to exist when the permanent becomes unprepared", {
    setup: { seats: [{ battlefield: ["Test Scholar // Test Lesson"] }, {}] },
    do: [{ activate: "Test Scholar // Test Lesson", ability: 0 }, { resolve: true }, { activate: "Test Scholar // Test Lesson", ability: 1 }, { resolve: true }],
    expect: [{ zone: "exile", count: 0 }],
  });

  run("the copy ceases to exist when the permanent leaves the battlefield", {
    setup: { seats: [{ hand: ["Test Unmake"], battlefield: ["Test Scholar // Test Lesson"] }, {}] },
    do: [{ activate: "Test Scholar // Test Lesson", ability: 0 }, { resolve: true }, { cast: "Test Unmake" }, { targets: ["Test Scholar // Test Lesson"] }, { resolve: true }],
    expect: [{ zone: "exile", count: 0 }, { zone: "graveyard", seat: 0, has: ["Test Scholar // Test Lesson"] }],
  });

  run("the card itself is only ever its normal characteristics: cast from the hand it is the creature (723.4)", {
    setup: { seats: [{ hand: ["Test Scholar // Test Lesson"], battlefield: ["Forest"] }, {}] },
    do: [{ cast: "Test Scholar // Test Lesson" }, { resolve: true }],
    expect: [{ chars: "Test Scholar // Test Lesson", name: "Test Scholar", power: 1 }],
  });

  run("an opponent can't cast the copy", {
    setup: { seats: [{ battlefield: ["Test Scholar // Test Lesson"] }, { battlefield: ["Forest"] }] },
    do: [{ activate: "Test Scholar // Test Lesson", ability: 0 }, { resolve: true }, { passTo: { seat: 1, step: "main1" } }, { refused: { cast: "Test Lesson@0" } }],
  });
});
