"use client";

// The opening-hand dialog, desktop and phones (split from table-dialogs.tsx, Dec 6, 2026). Pin a card (Dec 6, 2026):
// up to 3 cards start in every opening hand, mulligans too, with the odds of that hand coming up for real.
import { useEffect, useMemo, useState } from "react";
import { bottomCount, keep, mulligan, setPinned, type GameState, type Instance } from "@/core/playtest/game";
import { percent, pinOdds, type PinLibraryCard } from "@/core/playtest/pin-odds";
import { X } from "@/components/icons/x";

const MAX_PINS = 3;

export function MulliganDialog({
  game,
  update,
  card,
  onInspect,
}: {
  game: GameState;
  update: (fn: (g: GameState) => GameState) => void;
  card: (iid: string) => Instance;
  onInspect?: (iid: string) => void;
}) {
  const cost = bottomCount(game.mulligans + 1, game.freeMulligan);
  const lands = game.zones.hand.filter((iid) => card(iid).land).length;
  // Closing (the ✕, a click outside, or Esc) keeps this hand, like Keep (friend test: there was no way out).
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && update(keep);
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [update]);
  return (
    <div
      className={`fixed inset-0 z-50 flex items-center justify-center bg-black/60 ${onInspect ? "p-2" : "p-6"}`}
      role="dialog"
      aria-modal="true"
      aria-label="Opening hand"
      // On a phone a stray tap beside the cards shouldn't decide the hand: the buttons do that.
      onClick={onInspect ? undefined : () => update(keep)}
    >
      <div className={`relative max-h-full w-full max-w-5xl overflow-y-auto rounded-2xl bg-background shadow-xl ${onInspect ? "p-3" : "p-5"}`} onClick={(e) => e.stopPropagation()}>
        <button
          type="button"
          onClick={() => update(keep)}
          title="Close and keep this hand"
          aria-label="Close and keep this hand"
          className={`absolute right-2 top-2 flex items-center justify-center rounded-md opacity-70 hover:bg-foreground/10 hover:opacity-100 ${onInspect ? "h-11 w-11" : "h-9 w-9"}`}
        >
          <X size={18} />
        </button>
        <div className="flex flex-wrap items-baseline justify-between gap-2 pr-10">
          <h2 className="text-lg font-semibold">
            Opening hand{game.mulligans > 0 && ` (mulligan ${game.mulligans})`}: {lands} {lands === 1 ? "land" : "lands"}
          </h2>
          <label className={`flex items-center gap-2 text-sm ${onInspect ? "min-h-11" : ""}`}>
            <input
              type="checkbox"
              className={onInspect ? "h-5 w-5" : ""}
              checked={game.freeMulligan}
              onChange={(e) => update((g) => ({ ...g, freeMulligan: e.target.checked }))}
            />
            First mulligan is free (multiplayer rule)
          </label>
        </div>
        <PinRow game={game} update={update} phone={!!onInspect} />
        <div className={onInspect ? "mt-3 grid grid-cols-4 gap-1.5" : "mt-4 flex flex-wrap justify-center gap-2"}>
          {game.zones.hand.map((iid) => {
            const c = card(iid);
            if (onInspect)
              return (
                <button key={iid} type="button" onClick={() => onInspect(iid)} aria-label={`See ${c.name}`}>
                  {c.image ? (
                    <img src={c.image} alt="" draggable={false} className="w-full rounded-[4.75%/3.5%] shadow" />
                  ) : (
                    <span className="flex aspect-[63/88] w-full items-center justify-center rounded-lg border p-1 text-center text-[11px]">{c.name}</span>
                  )}
                </button>
              );
            return c.image ? (
              <img key={iid} src={c.image} alt={c.name} className="w-[130px] rounded-[4.75%/3.5%] shadow" />
            ) : (
              <span key={iid} className="flex aspect-[63/88] w-[130px] items-center justify-center rounded-lg border p-2 text-center text-xs">
                {c.name}
              </span>
            );
          })}
        </div>
        <div className="mt-5 flex flex-wrap items-center justify-end gap-3">
          <p className="mr-auto text-sm opacity-70">
            {bottomCount(game.mulligans, game.freeMulligan) > 0
              ? `Keeping puts ${bottomCount(game.mulligans, game.freeMulligan)} on the bottom.`
              : "Keeping this hand costs nothing."}{" "}
            Closing also keeps your hand.
          </p>
          <button
            type="button"
            onClick={() => update(mulligan)}
            className="min-h-11 rounded-lg border border-foreground/20 px-4 hover:bg-foreground/10"
          >
            Mulligan{cost > 0 ? ` (then ${cost} to the bottom)` : " (free)"}
          </button>
          <button type="button" onClick={() => update(keep)} className="min-h-11 rounded-lg bg-accent px-5 font-medium text-accent-ink">
            Keep
          </button>
        </div>
      </div>
    </div>
  );
}


/** Pin cards into the opening hand, and what that hand's odds are. */
function PinRow({ game, update, phone }: { game: GameState; update: (fn: (g: GameState) => GameState) => void; phone: boolean }) {
  const [picking, setPicking] = useState(false);
  const pinned = game.pinned ?? [];
  // Every card that can be drawn (commanders and tokens stay out), one entry per card with its copies.
  const library = useMemo(() => {
    const byId = new Map<string, PinLibraryCard & { name: string }>();
    for (const c of Object.values(game.cards)) {
      if (c.commander || c.token) continue;
      const had = byId.get(c.oracleId);
      if (had) had.quantity++;
      else byId.set(c.oracleId, { oracleId: c.oracleId, name: c.name, land: c.land, quantity: 1 });
    }
    return [...byId.values()].sort((a, b) => a.name.localeCompare(b.name));
  }, [game.cards]);
  const nameOf = (id: string) => library.find((c) => c.oracleId === id)?.name ?? "a card";
  const odds = pinned.length ? pinOdds(library, pinned) : null;
  const control = phone ? "min-h-11" : "min-h-9";
  return (
    <div className="mt-3 text-sm">
      <div className="flex flex-wrap items-center gap-2">
        {pinned.map((id) => (
          <span key={id} className="flex items-center gap-1 rounded-md border border-line bg-panel pl-2.5">
            Pinned: {nameOf(id)}
            <button
              type="button"
              onClick={() => update((g) => setPinned(g, pinned.filter((p) => p !== id)))}
              aria-label={`Unpin ${nameOf(id)}`}
              title="Unpin"
              className={`flex ${control} w-9 items-center justify-center opacity-70 hover:opacity-100`}
            >
              <X size={14} />
            </button>
          </span>
        ))}
        {pinned.length < MAX_PINS &&
          (picking ? (
            <select
              autoFocus
              aria-label="Card to start in your opening hand"
              defaultValue=""
              onChange={(e) => {
                const id = e.target.value;
                setPicking(false);
                if (id) update((g) => setPinned(g, [...pinned, id]));
              }}
              onBlur={() => setPicking(false)}
              className={`${control} max-w-full rounded-md border border-line bg-panel px-2`}
            >
              <option value="">Pick a card…</option>
              {library
                .filter((c) => !pinned.includes(c.oracleId))
                .map((c) => (
                  <option key={c.oracleId} value={c.oracleId}>
                    {c.name}
                    {c.quantity > 1 ? ` (${c.quantity})` : ""}
                  </option>
                ))}
            </select>
          ) : (
            <button type="button" onClick={() => setPicking(true)} className={`${control} rounded-md border border-line px-3 hover:bg-foreground/10`} title="Start every opening hand with a card you want to test">
              {pinned.length ? "Pin another card" : "Pin a card to this hand"}
            </button>
          ))}
      </div>
      {odds && (
        <p className="mt-1.5 opacity-80">
          {odds.cards.length === 1
            ? `A random 7 has ${nameOf(odds.cards[0].oracleId)} ${percent(odds.cards[0].opening)} of the time (${percent(odds.cards[0].withMulligan)} with one more free mulligan).`
            : `A random 7 has all ${odds.cards.length} pinned cards ${percent(odds.allPinned)} of the time (${odds.cards.map((c) => `${nameOf(c.oracleId)} ${percent(c.opening)}`).join(", ")}).`}{" "}
          With {odds.cards.length === 1 ? "it" : "them"} in hand, {percent(odds.keepable)} of hands have 2 to 4 lands.
        </p>
      )}
    </div>
  );
}
