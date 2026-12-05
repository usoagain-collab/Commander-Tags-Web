# End-to-end tests

Playwright drives a real Chromium through the main flows of the site (refactor milestone M0). They are the
safety net for the refactor: if one breaks, a change broke something a person would notice.

## Where they run

- **Every pull request**: `.github/workflows/e2e.yml` runs them against the Vercel preview as soon as it is
  ready. The result shows as "Browser tests" on the PR.
- **By hand**: Actions tab, "End-to-end tests", Run workflow, with any address (default https://deckgenome.com).
- **On a laptop**: `npm run build && npm run start` in one terminal, then `npm run e2e` in another
  (reads `.env.local`, tests http://localhost:3000). `E2E_BASE_URL=https://... npm run e2e` tests another site.
  `npx playwright test --ui` shows each step in a browser.

## Sign-in and test data

- Signed-in tests use their own account, `e2e-user@commander-tags.test` (no password), never David's or the
  local test account. `support/global-setup.ts` signs it in with the service-role key, the same way
  `/auth/dev-login` does, and saves the session cookies. Without `SUPABASE_SERVICE_ROLE_KEY` those tests skip.
- Each test that needs a deck gets a fresh private "E2E: …" Omo deck (`deck` fixture), deleted afterwards.
  Global setup and teardown also delete everything the account owns, so a crashed run leaves nothing behind.
- Vercel previews sit behind Vercel's own sign-in; `VERCEL_AUTOMATION_BYPASS_SECRET` gets the tests past it.
- The database is the real one (there is only one), so tests read and write through the same functions the site
  uses. They run 3 at a time to go easy on it.

## Layout

| Folder | Project | What |
| --- | --- | --- |
| `public/` | public (signed out, desktop) | home, guide, terms, privacy, login, 404, precons, browse, try the builder, private deck stays private |
| `app/` | signed-in (desktop) | My decks, new deck, quick add, undo / redo, import, export, card sheet, rename, Suggest, Search, Stats, Bracket, History, Share, playtest, collection import, wish list, settings, scanner screen, movable panels and card size |
| `phone/` | phone (Pixel 7) | deck page, the touch playtester, panel order on the deck page and collection |

Helpers in `support/`: `fixtures.ts` (the `deck` fixture, `openDeck`, `fromMore`, `quickAdd`, `exportedText`,
`waitForSaved`), `admin.ts` (seeding and reading the database).

## Writing a new test

- Find things the way a person would: `getByRole` with the visible name, `getByLabel`. Avoid CSS classes.
- Check the result in the database (`waitForSaved`, `savedCards`) rather than only on screen: autosave is
  what loses work when it breaks.
- Name test decks with `DECK_PREFIX` and keep them private.
