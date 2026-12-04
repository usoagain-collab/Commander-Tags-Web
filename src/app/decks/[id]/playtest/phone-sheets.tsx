"use client";

// The phone table's bottom sheets: menu, life, library, command zone and the card sheet (split from phone-table.tsx, refactor M5a).
import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import {
  addCounter,
  flipCard,
  toggleFaceDown,
  commanderTax,
  COUNTER_KINDS,
  draw,
  move,
  putOnBottom,
  setLife,
  setTopRevealed,
  shuffleLibrary,
  toggleTap,
  untapAll,
  zoneOf,
  type GameState,
  type Instance,
  type Zone,
} from "@/core/playtest/game";
import { type Update, type MoveCard, type Tool, CardFace } from "./phone-parts";
import { Flag } from "@/components/icons/flag";
import { ChevronDown } from "@/components/icons/chevron-down";

// ---------- sheets ----------

/** A bottom sheet: big buttons within thumb reach. Tapping outside or Esc closes it. */
export function Sheet({ title, onClose, z = "z-40", children }: { title: string; onClose: () => void; z?: string; children: React.ReactNode }) {
  const opened = useRef(Date.now());
  // Phones send a late "click" where the finger lifted. Without this pause, the tap that opened the sheet could land
  // on whichever button just appeared under it.
  const [ready, setReady] = useState(false);
  useEffect(() => {
    const t = window.setTimeout(() => setReady(true), 350);
    return () => window.clearTimeout(t);
  }, []);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);
  return (
    <div
      className={`fixed inset-0 ${z} flex flex-col justify-end bg-black/60`}
      role="dialog"
      aria-modal="true"
      aria-label={title}
      onClick={() => {
        // The finger that opened this by holding a card can lift right here: that isn't a tap outside.
        if (Date.now() - opened.current > 350) onClose();
      }}
    >
      <div style={{ pointerEvents: ready ? undefined : "none" }} className="max-h-[92dvh] overflow-y-auto overscroll-contain rounded-t-2xl border-t border-foreground/15 bg-background p-3 pb-[calc(env(safe-area-inset-bottom)+0.75rem)] shadow-2xl" onClick={(e) => e.stopPropagation()}>
        <div className="mb-2 flex items-center justify-between gap-2">
          <h2 className="min-w-0 font-semibold leading-tight">{title}</h2>
          <button type="button" onClick={onClose} className="btn min-h-11 shrink-0">
            Close
          </button>
        </div>
        {children}
      </div>
    </div>
  );
}

export function SheetButton({ onClick, primary, disabled, children }: { onClick: () => void; primary?: boolean; disabled?: boolean; children: React.ReactNode }) {
  return (
    <button type="button" onClick={onClick} disabled={disabled} className={`btn min-h-12 w-full ${primary ? "btn-accent" : ""}`}>
      {children}
    </button>
  );
}

export function MenuSheet({
  game,
  deck,
  update,
  onTool,
  onTidy,
  onNewGame,
  onClose,
}: {
  game: GameState;
  deck: { id: string; name: string };
  update: Update;
  onTool: (t: Tool) => void;
  onTidy: () => void;
  onNewGame: () => void;
  onClose: () => void;
}) {
  const [confirming, setConfirming] = useState(false);
  const playing = game.stage === "playing";
  const act = (fn: () => void) => () => {
    fn();
    onClose();
  };
  return (
    <Sheet title="Menu" onClose={onClose}>
      <div className="grid grid-cols-2 gap-2">
        <SheetButton disabled={!playing} onClick={act(() => update((g) => draw(g)))}>
          Draw a card
        </SheetButton>
        <SheetButton disabled={!playing} onClick={act(() => update(untapAll))}>
          Untap all
        </SheetButton>
        <SheetButton disabled={!playing} onClick={act(() => onTool("tokens"))}>
          Create token
        </SheetButton>
        <SheetButton disabled={!playing} onClick={act(() => onTool("search"))}>
          Search library
        </SheetButton>
        <SheetButton disabled={!playing} onClick={act(() => onTool("scry"))}>
          Scry / surveil
        </SheetButton>
        <SheetButton disabled={!playing} onClick={act(() => onTool("mill"))}>
          Mill
        </SheetButton>
        <SheetButton onClick={act(() => update(shuffleLibrary))}>Shuffle library</SheetButton>
        <SheetButton disabled={!playing} onClick={act(onTidy)}>
          Tidy the field
        </SheetButton>
      </div>
      <label className="mt-2 flex min-h-12 items-center gap-3 rounded-lg border border-foreground/15 px-3 text-sm">
        <input type="checkbox" className="h-5 w-5" checked={!!game.topRevealed} onChange={(e) => update((g) => setTopRevealed(g, e.target.checked))} />
        Keep the library&apos;s top card face up
      </label>
      <div className="mt-2 grid grid-cols-2 gap-2">
        {confirming ? (
          <SheetButton primary onClick={act(onNewGame)}>
            Yes, start over
          </SheetButton>
        ) : (
          <SheetButton onClick={() => setConfirming(true)}>New game</SheetButton>
        )}
        <Link href={`/decks/${deck.id}`} className="btn min-h-12 w-full">
          Back to deck
        </Link>
      </div>
    </Sheet>
  );
}

export function LifeSheet({ game, update, onClose }: { game: GameState; update: Update; onClose: () => void }) {
  const change = (by: number) => update((g) => setLife(g, g.life + by));
  return (
    <Sheet title="Life total" onClose={onClose}>
      <p className="display py-2 text-center text-5xl tabular-nums text-accent">{game.life}</p>
      <div className="grid grid-cols-4 gap-2">
        {[-5, -1, 1, 5].map((by) => (
          <SheetButton key={by} onClick={() => change(by)}>
            {by > 0 ? `+${by}` : `−${-by}`}
          </SheetButton>
        ))}
      </div>
    </Sheet>
  );
}

export function LibrarySheet({ game, update, onTool, onInspect, onClose }: { game: GameState; update: Update; onTool: (t: Tool) => void; onInspect: (iid: string) => void; onClose: () => void }) {
  const playing = game.stage === "playing";
  const n = game.zones.library.length;
  const top = game.topRevealed && n ? game.cards[game.zones.library[0]] : null;
  const tool = (t: Tool) => () => {
    onTool(t);
    onClose();
  };
  return (
    <Sheet title={`Library: ${n} ${n === 1 ? "card" : "cards"}`} onClose={onClose}>
      {top && (
        <button type="button" onClick={() => onInspect(top.iid)} aria-label={`Top card: ${top.name}. See it`} className="mx-auto mb-2 block w-28">
          <CardFace inst={top} />
        </button>
      )}
      <div className="grid grid-cols-2 gap-2">
        <div className="col-span-2">
          <SheetButton
            primary
            disabled={!playing || !n}
            onClick={() => {
              update((g) => draw(g));
              onClose();
            }}
          >
            Draw a card
          </SheetButton>
        </div>
        <SheetButton disabled={!playing} onClick={tool("search")}>
          Search
        </SheetButton>
        <SheetButton disabled={!playing} onClick={tool("scry")}>
          Scry / surveil
        </SheetButton>
        <SheetButton disabled={!playing} onClick={tool("mill")}>
          Mill
        </SheetButton>
        <SheetButton
          onClick={() => {
            update(shuffleLibrary);
            onClose();
          }}
        >
          Shuffle
        </SheetButton>
      </div>
    </Sheet>
  );
}

export function CommandSheet({ game, onCast, onInspect, onClose }: { game: GameState; onCast: (iid: string) => void; onInspect: (iid: string) => void; onClose: () => void }) {
  const commanders = Object.values(game.cards).filter((c) => c.commander);
  return (
    <Sheet title="Command zone" onClose={onClose}>
      {commanders.length === 0 && <p className="text-sm text-foreground/75">This deck has no commander set.</p>}
      <ul className="space-y-3">
        {commanders.map((c) => {
          const here = zoneOf(game, c.iid) === "command";
          return (
            <li key={c.iid} className="flex gap-3">
              <button type="button" onClick={() => onInspect(c.iid)} aria-label={`See ${c.name}`} className="w-24 shrink-0">
                <CardFace inst={c} />
              </button>
              <div className="min-w-0 flex-1 space-y-2">
                <p className="font-medium">{c.name}</p>
                <p className="text-sm text-foreground/80">
                  Commander tax: +{commanderTax(game, c.iid)}
                  {!here && ` · now in ${zoneLabel(zoneOf(game, c.iid))}`}
                </p>
                {here && (
                  <SheetButton
                    primary
                    disabled={game.stage !== "playing"}
                    onClick={() => {
                      onCast(c.iid);
                      onClose();
                    }}
                  >
                    Cast
                  </SheetButton>
                )}
              </div>
            </li>
          );
        })}
      </ul>
    </Sheet>
  );
}

export const zoneLabel = (z: Zone | null) => (z === "battlefield" ? "play" : z === "library" ? "the library" : z === "hand" ? "hand" : z === "graveyard" ? "the graveyard" : z === "exile" ? "exile" : "the command zone");

/**
 * A card seen big, with what you can do with it from where it is. Opens from a tap in hand, a hold on the field, and
 * any card in the zone viewers.
 */
export function CardSheet({
  game,
  iid,
  update,
  onMove,
  onFlag,
  canFlag,
  onClose,
}: {
  game: GameState;
  iid: string;
  update: Update;
  onMove: MoveCard;
  onFlag: (inst: Instance) => void;
  canFlag: boolean;
  onClose: () => void;
}) {
  const [custom, setCustom] = useState("");
  const [countersOpen, setCountersOpen] = useState(() => Object.keys(game.battlefield[iid]?.counters ?? {}).length > 0);
  const inst = game.cards[iid];
  const zone = zoneOf(game, iid);
  // The card can stop existing (a token leaving the battlefield).
  if (!inst || !zone) return null;
  const placed = game.battlefield[iid];
  const onField = zone === "battlefield";
  const go = (to: Zone, opts?: Parameters<typeof move>[3]) => {
    onMove(iid, to, opts);
    onClose();
  };
  const kinds = [...new Set([...COUNTER_KINDS, ...Object.keys(placed?.counters ?? {})])];
  const playing = game.stage === "playing";

  const counters = onField && (
            <details className="mb-2 rounded-lg border border-foreground/15 px-3" open={countersOpen} onToggle={(e) => setCountersOpen(e.currentTarget.open)}>
              <summary className="flex min-h-12 cursor-pointer items-center justify-between font-medium">
                Counters
                <span aria-hidden className="text-sm text-foreground/70">
                  {Object.values(placed?.counters ?? {}).reduce((a, b) => a + Math.abs(b), 0) || <ChevronDown size={16} className="inline-block" />}
                </span>
              </summary>
              <ul className="space-y-1">
                {kinds.map((k) => (
                  <li key={k} className="flex items-center gap-2">
                    <span className="min-w-0 flex-1 truncate">{k}</span>
                    <button type="button" aria-label={`Remove a ${k} counter`} onClick={() => update((g) => addCounter(g, iid, k, -1))} className="btn h-11 w-11 p-0">
                      −
                    </button>
                    <span className="w-6 text-center tabular-nums">{placed?.counters?.[k] ?? 0}</span>
                    <button type="button" aria-label={`Add a ${k} counter`} onClick={() => update((g) => addCounter(g, iid, k, 1))} className="btn h-11 w-11 p-0">
                      +
                    </button>
                  </li>
                ))}
              </ul>
              <form
                className="mb-3 mt-2 flex gap-2"
                onSubmit={(e) => {
                  e.preventDefault();
                  const name = custom.trim().toLowerCase();
                  if (name) update((g) => addCounter(g, iid, name, 1));
                  setCustom("");
                }}
              >
                <input
                  value={custom}
                  onChange={(e) => setCustom(e.target.value)}
                  placeholder="Other counter, e.g. time"
                  maxLength={20}
                  aria-label="Other counter name"
                  className="min-h-11 min-w-0 flex-1 rounded-md border border-foreground/20 bg-background px-3 text-base"
                />
                <button type="submit" className="btn min-h-11 shrink-0">
                  Add
                </button>
              </form>
            </details>
  );

  return (
    <Sheet title={inst.name} onClose={onClose} z="z-[60]">
      <div className="mx-auto mb-3 w-[min(60vw,36dvh,20rem)]">
        <CardFace inst={inst} reveal />
        {inst.faceDown && <p className="mt-1 text-center text-sm text-foreground/75">Face down: only you see this face.</p>}
        {/* Flipping is part of the game: an MDFC flipped in hand plays as that face, a transformed card stays turned. */}
        {inst.back && !inst.faceDown && (
          <button type="button" onClick={() => update((g) => flipCard(g, iid))} className="btn mt-1 min-h-11 w-full">
            ⇄ Flip to {inst.flipped ? "front" : "back"}
          </button>
        )}
      </div>
      {game.stage === "bottom" && zone === "hand" ? (
        <SheetButton
          primary
          onClick={() => {
            update((g) => putOnBottom(g, iid));
            onClose();
          }}
        >
          Put on the bottom ({game.toBottom} to go)
        </SheetButton>
      ) : game.stage !== "playing" ? null : (
        <>
          <div className="mb-2">
            {onField ? (
              <SheetButton
                primary
                onClick={() => {
                  update((g) => toggleTap(g, iid));
                  onClose();
                }}
              >
                {placed?.tapped ? "Untap" : "Tap"}
              </SheetButton>
            ) : (
              <SheetButton primary onClick={() => go("battlefield")}>
                {zone === "command" ? "Cast" : "Play"}
              </SheetButton>
            )}
          </div>
          {counters}
          <div className="grid grid-cols-2 gap-2">
            {playing && (zone === "battlefield" || zone === "exile" || zone === "hand") && (
              <div className="col-span-2">
                <SheetButton onClick={() => update((g) => toggleFaceDown(g, iid))}>{inst.faceDown ? "Turn face up" : "Turn face down"}</SheetButton>
              </div>
            )}
            {inst.token ? (
              <div className="col-span-2">
                <SheetButton onClick={() => go("graveyard")}>Remove token</SheetButton>
              </div>
            ) : (
              <>
                {zone !== "hand" && <SheetButton onClick={() => go("hand")}>To hand</SheetButton>}
                {zone !== "graveyard" && <SheetButton onClick={() => go("graveyard")}>To graveyard</SheetButton>}
                {zone !== "exile" && <SheetButton onClick={() => go("exile")}>To exile</SheetButton>}
                <SheetButton onClick={() => go("library", { library: "top" })}>Library top</SheetButton>
                <SheetButton onClick={() => go("library", { library: "bottom" })}>Library bottom</SheetButton>
                {inst.commander && zone !== "command" && <SheetButton onClick={() => go("command")}>To command zone</SheetButton>}
              </>
            )}
          </div>
          {!inst.token && canFlag && (
            <button
              type="button"
              onClick={() => {
                onFlag(inst);
                onClose();
              }}
              className="btn mt-3 min-h-12 w-full"
            >
              <Flag size={16} aria-hidden />
              Flag as underperformer
            </button>
          )}
        </>
      )}
    </Sheet>
  );
}
