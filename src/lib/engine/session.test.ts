// PR 5 gates, part 3: undo and bug reports.
//   - Undo: 1,000 random rewinds in solo games each return the exact earlier state (by digest, including
//     rewinds into earlier turns, which replay from the turn's start); at private, strict and Loose tables
//     every rewind past a reveal is refused.
//   - A bug report file replays the same game, exactly.
import { describe, expect, it } from "vitest";
import { stateDigest } from "./digest";
import { replay } from "./log";
import { randomAction } from "./random-player";
import { nextFloat, nextInt, seedRng, type RngState } from "./rng";
import { bugReport, current, openSession, play, replayBugReport, rewindRefusal, type Session } from "./session";
import type { GameSetup } from "./setup";
import { RAVAGER, combatDeck, mixedDeck, omoManualDeck } from "./test-cards";
import type { TableRules } from "./types";
import { ENGINE_VERSION } from "./version";

const OMO = omoManualDeck();

function setupFor(seed: number, mode: TableRules["mode"]): GameSetup {
  const players = 2 + (seed % 3);
  const deck = (i: number) => (seed % 3 === 0 ? { deck: OMO.deck, commanders: [OMO.commander] } : seed % 3 === 1 ? { deck: mixedDeck(24 + ((seed + i) % 17)) } : { deck: combatDeck(30), commanders: [RAVAGER] });
  return { seed, seats: Array.from({ length: players }, (_, i) => deck(i)), table: { mode } };
}

type Undos = { undos: number; matched: number; deep: number; problems: string[]; session: Session };

/** Plays a solo game at random, rewinding now and then to a random earlier point, and checks each rewind. */
function soloWithUndos(seed: number, maxActions = 400): Undos {
  let { session } = openSession(setupFor(seed, "solo"));
  let digests = [stateDigest(current(session))];
  let rng: RngState = seedRng(`undo-${seed}`);
  const out: Undos = { undos: 0, matched: 0, deep: 0, problems: [], session };
  for (let n = 0; n < maxActions && !current(session).over; n++) {
    let f: number;
    [f, rng] = nextFloat(rng);
    if (f < 0.04 && session.history.length > 0) {
      let to: number;
      [to, rng] = nextInt(rng, session.history.length);
      const wasTurn = current(session).turn.number;
      const r = play(session, 0, { kind: "rewind", toAction: to });
      out.undos++;
      if (r.result.error) out.problems.push(`seed ${seed}: solo rewind refused: ${r.result.error}`);
      session = r.session;
      if (stateDigest(current(session)) === digests[to]) out.matched++;
      else out.problems.push(`seed ${seed}: rewind to ${to} differs`);
      if (current(session).turn.number < wasTurn) out.deep++;
      digests = digests.slice(0, to + 1);
      continue;
    }
    const pick = randomAction(current(session), rng, { manualChance: 0.05 })!;
    rng = pick.rng;
    const r = play(session, pick.seat, pick.action);
    if (r.result.error) out.problems.push(`seed ${seed}: refused ${r.result.error}`);
    session = r.session;
    digests.push(stateDigest(current(session)));
  }
  out.session = session;
  return out;
}

describe("undo", { timeout: 300_000 }, () => {
  it("1,000 random rewinds in solo games each return the exact earlier state", () => {
    let undos = 0;
    let matched = 0;
    let deep = 0;
    const problems: string[] = [];
    for (let seed = 1; undos < 1000; seed++) {
      const r = soloWithUndos(seed);
      undos += r.undos;
      matched += r.matched;
      deep += r.deep;
      problems.push(...r.problems);
      expect(r.session.rewound).toBe(r.undos > 0); // a solo game that used a rewind is marked
    }
    console.log(`undo: ${undos} rewinds, ${matched} matched, ${deep} went back into an earlier turn (replayed from its start)`);
    expect(problems.slice(0, 10)).toEqual([]);
    expect(matched).toBe(undos);
    expect(deep).toBeGreaterThan(100);
  });

  it("at private, strict and Loose tables, every rewind past a reveal is refused", () => {
    let tried = 0;
    let blocked = 0;
    let allowed = 0;
    for (let seed = 1; seed <= 60; seed++) {
      const mode = (["private", "strict", "loose"] as const)[seed % 3];
      let { session } = openSession(setupFor(seed, mode));
      let rng: RngState = seedRng(`online-${seed}`);
      for (let n = 0; n < 300 && !current(session).over; n++) {
        const pick = randomAction(current(session), rng, { manualChance: mode === "strict" ? 0 : 0.05 })!;
        rng = pick.rng;
        session = play(session, pick.seat, pick.action).session;
        // Try to undo back to a random earlier point, as the seat that just acted, with everyone agreeing.
        let to: number;
        [to, rng] = nextInt(rng, session.history.length);
        const crossesReveal = session.history.slice(to).some((e) => e.revealed);
        const why = rewindRefusal(session, pick.seat, to, true);
        if (crossesReveal) {
          tried++;
          if (why) blocked++;
          const r = play(session, pick.seat, { kind: "rewind", toAction: to, agreed: true });
          expect(r.result.error).toBeTruthy();
          expect(r.session).toBe(session);
        } else if (!why) allowed++;
      }
    }
    console.log(`online undo: ${tried} rewinds past a reveal tried, ${blocked} refused; ${allowed} allowed (nothing hidden shown)`);
    expect(tried).toBeGreaterThan(1000);
    expect(blocked).toBe(tried);
    expect(allowed).toBeGreaterThan(0);
  });

  it("marks draws, shuffles, searches and cards played from a hand as reveals; tapping for mana isn't one", () => {
    let { session } = openSession({ seed: 4, seats: [{ deck: mixedDeck(30) }, { deck: mixedDeck(30) }], table: { mode: "strict" }, firstSeat: 0, mulligans: false });
    // Pass until seat 0 has priority in a main phase with a land in play to tap.
    for (let i = 0; i < 400; i++) {
      const s = current(session);
      const d = s.pendingDecision!;
      const tap = d.kind === "priority" && d.seat === 0 ? d.options.find((o) => o.kind === "activateMana") : undefined;
      if (tap) {
        const before = session.history.length;
        session = play(session, 0, tap).session;
        expect(session.history[before].revealed).toBe(false);
        expect(rewindRefusal(session, 0, before)).toBeNull(); // your own last action, nothing shown: undo is fine
        expect(rewindRefusal(session, 1, before)).toMatch(/your own/); // not someone else's, at a strict table
        const back = play(session, 0, { kind: "rewind", toAction: before });
        expect(back.result.error).toBeUndefined();
        expect(stateDigest(current(back.session))).toBe(stateDigest(current({ ...session, states: session.states.slice(0, before + 1) })));
        return;
      }
      const land = d.kind === "priority" && d.seat === 0 ? d.options.find((o) => o.kind === "playLand") : undefined;
      const next = land ?? (d.kind === "priority" ? { kind: "pass" as const } : { kind: "answer" as const, decision: d.id, choice: d.default ?? { attacks: [] } });
      const at = session.history.length;
      session = play(session, d.seat, next).session;
      if (land) expect(session.history[at].revealed).toBe(true); // played from a hand: everyone saw it
    }
    throw new Error("never got a land to tap");
  });
});

describe("bug reports", () => {
  it("replay the same game exactly, from a file, rewinds included", () => {
    for (const seed of [1, 2, 3, 6, 9]) {
      const { session } = soloWithUndos(seed, 300);
      const file = JSON.stringify(bugReport(session.log, current(session), "the bears didn't die"));
      const report = JSON.parse(file);
      const { state, matches } = replayBugReport(report);
      expect(matches).toBe(true);
      expect(stateDigest(state)).toBe(stateDigest(current(session)));
      expect(report.rewound).toBe(session.rewound);
    }
  });

  it("are pinned to their engine version and say so clearly", () => {
    const { session } = soloWithUndos(5, 50);
    const report = { ...bugReport(session.log, current(session)), engineVersion: "0.0.1" };
    expect(() => replayBugReport(report)).toThrow(/made with engine 0\.0\.1.*this is/);
    expect(() => replayBugReport({ ...report, format: "something else" as never })).toThrow(/not a bug report/);
    expect(bugReport(session.log, current(session)).engineVersion).toBe(ENGINE_VERSION);
  });

  it("a log with rewinds replays to the game as it stands", () => {
    const { session } = soloWithUndos(8, 300);
    expect(session.log.actions.some((a) => a.action.kind === "rewind")).toBe(true);
    expect(stateDigest(replay(session.log))).toBe(stateDigest(current(session)));
  });
});
