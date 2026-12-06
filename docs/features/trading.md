# Trading between players

Decisions and build notes for trading. Index: [README.md](README.md). Builds on the "for trade" mark from trade
binders (migration 0072, `collection_cards.for_trade`; see [collection.md](collection.md)).

## Trading v1 (Dec 6, 2026; migration 0073)

- **David's call (Dec 6, 2026): anyone can see your for-trade cards, through an opt-in trade page.** Trading is off
  until you turn it on (Trades › Trade settings). Listed pages show on **Traders**, best matches first (cards on
  your wish list they have for trade, and your for-trade cards on their wish list). Unlisted pages work by link.
- **Defaults (posted to David Dec 6, 2026):** the site handles no money and no shipping (a safety line on every
  trade screen); optional "area" for meetups; prices from the daily data on both sides; header badge plus an email
  on offer, counter, accept, decline, cancel and done (`profiles.trade_emails`, default on, switch in Trade
  settings); block and report.
- **Flow:** offer (`propose_trade`), then the person whose turn it is accepts, declines or counters
  (`counter_trade` replaces the cards and passes the turn back). Accepting checks both sides still own the copies.
  Then each taps **Received**; when both have, `complete_trade` moves the copies: out of the giver rows (copies
  marked for trade first, then Unsorted, then the biggest piles; `for_trade` drops with them) and into the taker
  **From trades** box (Unsorted if it cannot be made). Copies the giver no longer has are still added to the taker
  and the log says so. Either person can cancel until it completes and message at any time.
- **Security:** no direct grants on any trade table; every read and write is a security definer function that
  checks the caller. Other people only ever see copies with `for_trade > 0`, summed per card, printing and finish
  (no binder names). Your side of an offer may use any copy you own; their side only their for-trade copies.
  Printing details on a trade are copied from the giver own row, never from the browser. Limits: 20 open offers,
  50 offers a day, 100 lines a trade, 99 copies a line, 200 log entries a trade, 10 reports a day. Blocking hides
  both trade pages from each other, drops them from Traders and cancels open trades between them. Reports land in
  `trade_reports` (read in the Supabase dashboard).
- **Code:** `supabase/migrations/0073_trading.sql`; `src/api/trades.ts`; `src/core/trade/trade.ts` (readers,
  offer building, totals, words; tested) and `email.ts`; `src/lib/trade/` (`load.ts` card details and your
  collection per printing, `notify.ts` emails with the service role after a step); screens `src/app/trades/`
  (list, settings, one trade, server actions) and `src/app/traders/` (Traders list, trade page with the offer
  builder; `?counter=<trade id>` opens a counter). Header: Trades in the account menu and `TradeBadge`
  (`trade_unread`, asked after load). Middleware: both paths are signed-in only and come back after sign-in.
- **Deploy order:** run 0072 (trade binders) first, then 0073, then the code. Before 0073 the pages say
  "Trading isn't switched on yet" and the badge stays hidden. `database.types.ts` has the 0073 functions added by
  hand; regenerate after the migration.
- **Later ideas:** trade history in Download my data, trade reputation (completed trades count), trading inside a
  playgroup only.
