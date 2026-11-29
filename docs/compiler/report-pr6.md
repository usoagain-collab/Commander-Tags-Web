# Card compiler: the first 500 cards (PR 6, Nov 29, 2026)

> **Update, PR 6b (same day):** the top four missing blocks landed (mana abilities with an extra effect, mana
> abilities that cost mana, cost reduction, activation conditions, plus `totalPower` / `greatestPower`). The 49
> manual cards that needed only those went back through the writer against their existing tests: 47 scripted and
> passing, 2 still manual (Boseiju: another player searches; Eiganjo: attacking selector). **The 500 now stand at
> 348 passing (69.6%), 152 manual, 0 failing.** Also found and fixed: activating a Signet with an empty pool now
> taps other sources for its {1} (601.2g), and `tidy` no longer deletes a script because of an old manual record
> (it had deleted the new scripts once; the writers rewrote them). The sections below are PR 6 as first run.

The 500 most played Commander cards (EDHREC rank) went through the compiler: a writer pass and a separate tester pass
per batch of 25, run as Claude Code agents on the Max plan, then the engine check. Numbers below are from
`npm run compiler -- check` (full detail in `engine-cards/report.json`).

## Result

| | Cards |
| --- | --- |
| Attempted | 500 |
| Scripted and passing (2+ running tests each, no "not yet" events) | **301 (60.2%)** |
| Manual (the language can't express them yet, missing blocks named) | 199 |
| Failing | 0 |

The plan's guess was 70%. We came in under it. The shortfall is mostly mana: lands and noncreature artifacts are
263 of the 500 and 112 of the 199 manual cards (63 of 191 lands, 49 of 72 artifacts), because mana abilities with an
extra effect or a mana cost (filter lands, pain lands, Signets, Talismans) aren't in the language yet. The spell
batches late in the queue ran 85-100%.

## Top 20 missing blocks

"Cards" = manual cards that name the block. "Alone" = cards it would finish by itself.

| # | Block | Cards | Alone |
| --- | --- | --- | --- |
| 1 | mana ability with an extra effect | 20 | 18 |
| 2 | mana abilities that cost mana | 20 | 10 |
| 3 | cost reduction | 16 | 12 |
| 4 | activation condition | 12 | 7 |
| 5 | choose a creature type | 10 | 4 |
| 6 | cast from another zone | 10 | 3 |
| 7 | commander selector | 8 | 4 |
| 8 | commander color identity | 6 | 4 |
| 9 | mana amount from a count | 6 | 2 |
| 10 | mana choice of mixed combinations | 6 | 0 |
| 11 | mana spending restrictions | 5 | 0 |
| 12 | extra land drops | 4 | 4 |
| 13 | change the target of a spell or ability | 4 | 0 |
| 14 | another player searches | 3 | 3 |
| 15 | copy a permanent as it enters with changes | 3 | 3 |
| 16 | mana abilities that sacrifice another permanent | 3 | 3 |
| 17 | no maximum hand size | 3 | 3 |
| 18 | greatest power among creatures | 3 | 1 |
| 19 | attack tax | 2 | 2 |
| 20 | attacking selector | 2 | 2 |

The top four alone would finish 47 cards, which would put the 500 at about 70%. "Can't be regenerated" was on this list
(8 cards) until it was added in this PR (`destroy` with `noRegenerate`).

## Pace on the Max plan

- 20 batches (19 of 25, one of 9 after a re-split), 40 agents, run five batches (10 agents) at a time.
- Agents: writers took 2-7 minutes a batch, testers 3-8. A wave of five batches finished in about 8-9 minutes,
  plus 5-15 minutes of check and test fixing by the lead session.
- Tokens: about 7.6 million across the 40 agents, about 380,000 a batch, about 15,000 a card.
- In practice: about 125 cards per half hour of session time, so the 500 took one long working session.
- **5,000 cards:** about 10 sessions like this one, so two to three weeks at three or four sessions a week, if the
  Max plan's weekly limit allows 7-8 million agent tokens a session (it held for this one). Cards further down the
  queue are less played and stranger, so expect a lower pass rate and more manual records until the top blocks land.

## What the tests caught in the engine

The tester never sees the script, so a disagreement is either a script bug, a test that guessed the move format
wrong, or an engine bug. Three were engine bugs, fixed here:

- **614.12:** an entering object's own replacement effects now see layer effects (Blood Moon on a check land).
- **601.2h:** a sacrifice, discard or exile cost with nothing to pay it now rolls the cast back instead of hanging.
- **701.19c:** "can't be regenerated" (new `noRegenerate` on `destroy`). Wrath of God's old script had left the clause
  out, and `replace.test.ts` used it to show regeneration working; that example now uses Supreme Verdict, and a new
  one shows Wrath ignoring the shield.

## Tester lessons (now in tester.md)

Most failed checks were tests guessing how the engine asks a question. Each repeated mistake went into
`docs/compiler/tester.md`: basic land mana order (WUBRG), "unless you pay" answered with pay / decline, a cast that
can't finish is rolled back (not refused), targets before costs, cost choices are always asked even with one
candidate, other single-answer choices are automatic, `orderTriggers` answered with `{ default: true }`, reaching
combat damage assignment, the 3+ seat turn-1 draw, and helper cards must be scripted.

## Known gaps and judgment calls

- **Simultaneous vs. one at a time:** writers wrote a few "each player" effects as steps in turn order (Windfall's
  discards, Rakdos Charm's damage, Geier Reach Sanitarium). Results match; only the order of triggers could differ.
- **"Any target"** includes battles in the new scripts but not in some older hand-written ones (Stoke the Flames,
  Kolaghan's Command). Harmless today (no battles in tests); worth one pass when battles get tests.
- **Myriad Landscape** made manual in review (two searches would differ from one for search triggers and shuffles).
- **Finale of Devastation** asks "search your library?" first, then the graveyard if you declined or found nothing,
  instead of one search over both zones.

## Gate

| Check | State |
| --- | --- |
| 500 cards attempted, pass rate reported | Done: 60.2% (target guess 70%) |
| Spot check: 25 random passing cards, at most 1 wrong | **Passed (David, Nov 29, 2026): 0 wrong scripts.** He marked 7; after review he agreed 6 were already right in the engine (the sheet and tests didn't show it) and Sun Titan was a test gap. All 7 got tests that fail on the fault; the sheet shows costs in plain words; a scan of every script found nothing more. See [spot-check.md](spot-check.md) |
| XMage comparison | Moved to Phase 2 (David's choice) |
| Pace and 5,000-card estimate | Above |
| Missing-block report, top 20 | Above |
