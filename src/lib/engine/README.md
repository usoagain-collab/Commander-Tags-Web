# Rules engine (`src/lib/engine/`)

A pure TypeScript Magic rules engine (Comprehensive Rules, Nov 6, 2026) for the Deck Genome Table. ESLint bans React,
Next, Supabase and `@/` imports here, and parameter mutation; tests deep-freeze every state (`freeze.ts`).

- **Entry points** (`index.ts`): `createGame(setup)`, `step(state, seat, action)` → `{ state, events, decision, error? }`
  (a refused action returns the same state object), `replay(log)`, `validateScript`, `runScenario`. Seat views are in
  `views.ts` (`view(state, seat)`), undo and bug reports in `session.ts`. `ENGINE_VERSION` in `version.ts`.
- **Core:** `state.ts`, `pmap.ts` (persistent object map), `engine.ts` (`step`: turn steps, priority, the settle loop), `players.ts` (losing, leaving, draws), `mana.ts`,
  `play.ts` (casting and activation), `combat.ts`, `commander.ts`, `mulligan.ts`, `triggers.ts` + `trigger-stack.ts`,
  `replace.ts` (replacement effects), `layers.ts` + `effects.ts` + `chars.ts` (613 layers), `manual.ts` (hand-run cards),
  `views.ts` (hidden information), `session.ts` (undo and bug reports).
- **Designations and mechanics:** `monarch.ts`, `dungeons.ts`, `radiation.ts`, `ring.ts`, `face-down.ts`, `room.ts`,
  `prepare.ts`, `suspend.ts`, `plot.ts`, `exert.ts`, `player-control.ts`, `saga.ts`, `phasing.ts`, `special.ts`.
- **Card language** (`lang/`, README there) runs the card scripts in `engine-cards/`.
- **Tests:** next to each file; gates in `random-games.test.ts` (1,000 random games), `views.test.ts`, `session.test.ts`,
  `speed.test.ts`. `npm run test:engine` (about 6 min). Rule numbers live in `rules-refs.ts`.

Design: `docs/engine-design.md`, `docs/card-language.md`, `docs/engine-*.md`. History: `docs/features/rules-engine.md`.
Moving this folder waits for a gap in card compiler PRs (the compiler uses these paths).
