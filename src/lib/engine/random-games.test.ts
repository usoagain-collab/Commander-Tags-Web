// PR 1 gates: 1,000 random games. Every action is checked against the invariants, every rollback must
// return the exact pre-cast state, and every game replayed from its log must end in an identical state.
import { describe, expect, it } from "vitest";
import { stateDigest } from "./digest";
import { step } from "./engine";
import { deepFreeze } from "./freeze";
import { checkInvariants } from "./invariants";
import { newLog, replay, type GameLog } from "./log";
import { randomAction } from "./random-player";
import { seedRng } from "./rng";
import { createGame, type GameSetup } from "./setup";
import { COMPANION, PARTNER_A, PARTNER_B, RAVAGER, combatDeck, mixedDeck } from "./test-cards";
import type { GameState } from "./types";

// CI plays 1,000 plus a quarter as many with continuous-effect cards (PR 4c), whose decks are kept apart so the
// earlier PRs' games stay the same. `RANDOM_GAMES=10000 npx vitest run src/lib/engine/random-games.test.ts`
// plays the PR 4c gate's 10,000 (and 2,500 more).
const GAMES = Number(process.env.RANDOM_GAMES ?? 1000);
const LAYER_GAMES = Math.ceil(GAMES / 4);
const MAX_ACTIONS = 600;

type Played = { layers: boolean; log: GameLog; end: GameState; problems: string[]; rollbacks: number; badRollbacks: number; actions: number; triggers: number; ordered: number; replaced: number; asked: number; effects: number; control: number; copies: number; draws: number };

function playRandom(seed: number, layers = false): Played {
  const players = 2 + (seed % 3);
  // Odd seeds: plain decks. Even seeds (PR 3): combat creatures, a commander or two partners, sometimes a companion,
  // and (PR 4a) creatures and artifacts with triggered abilities.
  const seat = (i: number) => {
    const size = 24 + ((seed + i) % 17);
    if (seed % 2 === 1) return { deck: mixedDeck(size) };
    const commanders = (seed + i) % 3 === 0 ? [PARTNER_A, PARTNER_B] : [RAVAGER];
    return { deck: combatDeck(size, layers), commanders, ...((seed + i) % 5 === 0 ? { companion: COMPANION } : {}) };
  };
  const setup: GameSetup = { seed, seats: Array.from({ length: players }, (_, i) => seat(i)) };
  const log = newLog(setup);
  let s = deepFreeze(createGame(setup).state);
  const problems = checkInvariants(s).map((p) => `start: ${p}`);
  let rng = seedRng(`player-${seed}`);
  let rollbacks = 0;
  let badRollbacks = 0;
  let triggers = 0;
  let ordered = 0;
  let replaced = 0;
  let asked = 0;
  let effects = 0;
  let control = 0;
  let copies = 0;
  while (!s.over && log.actions.length < MAX_ACTIONS) {
    const pick = randomAction(s, rng, { concedeChance: 0.0005 })!;
    rng = pick.rng;
    log.actions.push({ seat: pick.seat, action: pick.action });
    const r = step(s, pick.seat, pick.action);
    if (r.events.some((e) => e.type === "castRolledBack")) {
      rollbacks++;
      // a cast that rolls back in the step it began (no legal target) leaves the state untouched
      if (r.state !== (s.casting?.checkpoint ?? s)) badRollbacks++;
    }
    triggers += r.events.filter((e) => e.type === "trigger").length;
    if (s.pendingDecision?.kind === "orderTriggers") ordered++;
    replaced += r.events.filter((e) => e.type === "replaced" || e.type === "prevented" || e.type === "regenerated").length;
    if (s.pendingDecision?.kind === "orderReplacements") asked++;
    effects += r.events.filter((e) => e.type === "effectCreated").length;
    control += r.events.filter((e) => e.type === "controlChanged").length;
    copies += r.events.filter((e) => e.type === "copied").length;
    s = deepFreeze(r.state); // a stray mutation in the engine throws in the next step
    for (const p of checkInvariants(s)) problems.push(`seed ${seed}, action ${log.actions.length}: ${p}`);
    if (r.error) problems.push(`seed ${seed}, action ${log.actions.length}: random player sent a refused action: ${r.error}`);
  }
  const draws = s.over && s.winner === null ? 1 : 0;
  return { layers, log, end: s, problems, rollbacks, badRollbacks, actions: log.actions.length, triggers, ordered, replaced, asked, effects, control, copies, draws };
}

describe(`${GAMES} random games`, { timeout: 240_000 * Math.max(1, GAMES / 1000) }, () => {
  const results: Played[] = [];
  for (let seed = 1; seed <= GAMES; seed++) results.push(playRandom(seed));
  for (let seed = 1; seed <= LAYER_GAMES; seed++) results.push(playRandom(seed * 2, true)); // even seeds play combat decks

  it("hold every invariant after every action", () => {
    const problems = results.flatMap((r) => r.problems);
    expect(problems.slice(0, 10)).toEqual([]);
  });

  it("roll back every unpayable or cancelled cast to the exact earlier state", () => {
    const total = results.reduce((n, r) => n + r.rollbacks, 0);
    expect(total).toBeGreaterThan(100); // the random player does hit this path
    expect(results.reduce((n, r) => n + r.badRollbacks, 0)).toBe(0);
  });

  it("end in an identical state when replayed from their logs", () => {
    let mismatches = 0;
    for (const r of results) {
      const again = replay(JSON.parse(JSON.stringify(r.log))); // the log survives JSON, like a saved bug report
      if (stateDigest(again) !== stateDigest(r.end)) mismatches++;
    }
    expect(mismatches).toBe(0);
  });

  it("cover the paths that matter (games end, players lose, turns pass)", () => {
    const finished = results.filter((r) => r.end.over).length;
    const actions = results.reduce((n, r) => n + r.actions, 0);
    expect(finished).toBeGreaterThan(50);
    expect(actions).toBeGreaterThan(GAMES * 100);
    expect(results.some((r) => r.end.turn.number > 20)).toBe(true);
  });

  it("cover combat and Commander (PR 3)", () => {
    const losses = results.flatMap((r) => Object.values(r.end.seats).map((p) => p.lossReason ?? ""));
    expect(losses.filter((x) => x.includes("704.6c")).length).toBeGreaterThan(0);
    expect(results.filter((r) => Object.values(r.end.gameMemory.commanderCasts).some((n) => n >= 1)).length).toBeGreaterThan(100);
    expect(results.some((r) => Object.values(r.end.gameMemory.commanderCasts).some((n) => n >= 2))).toBe(true); // a recast, with tax
    expect(results.filter((r) => Object.values(r.end.seats).some((p) => Object.keys(p.commanderDamage).length > 0)).length).toBeGreaterThan(50);
  });

  it("cover triggered abilities (PR 4a)", () => {
    // Nov 28, 2026: 372 games put 1,055 triggered abilities on the stack; 131 asked a player to order theirs.
    expect(results.filter((r) => r.triggers > 0).length).toBeGreaterThan(300);
    expect(results.reduce((n, r) => n + r.triggers, 0)).toBeGreaterThan(800);
    expect(results.filter((r) => r.ordered > 0).length).toBeGreaterThan(50); // a player put two or more in order
  });

  it("cover replacement and prevention effects (PR 4b)", () => {
    const games = results.filter((r) => r.replaced > 0).length;
    const total = results.reduce((n, r) => n + r.replaced, 0);
    const asked = results.filter((r) => r.asked > 0).length;
    console.log(`replacement effects: ${games} games, ${total} events replaced, prevented or regenerated; ${asked} games asked a player to order them`);
    // Nov 28, 2026: 75 games, 156 events; 1 game asked for an order (two different effects on one event is rare
    // at random; replace.test.ts plays both orders on purpose).
    expect(games).toBeGreaterThan(50);
    expect(total).toBeGreaterThan(100);
    expect(asked).toBeGreaterThan(0);
  });

  it("cover continuous effects (PR 4c)", () => {
    const layered = results.filter((r) => r.layers);
    const games = layered.filter((r) => r.effects > 0).length;
    const total = layered.reduce((n, r) => n + r.effects, 0);
    const control = layered.reduce((n, r) => n + r.control, 0);
    const copies = layered.reduce((n, r) => n + r.copies, 0);
    const draws = results.reduce((n, r) => n + r.draws, 0);
    console.log(`continuous effects: ${games} games made ${total}; ${control} control changes, ${copies} copies of spells, ${draws} drawn games`);
    expect(games).toBeGreaterThan(LAYER_GAMES / 4);
    expect(control).toBeGreaterThan(0);
    expect(copies).toBeGreaterThan(0);
  });
});
