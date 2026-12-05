"use client";

// The desktop table's top bar, menus and keyboard sheet (split from playtest-table.tsx, refactor M5a).
import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { tableName } from "./card-picture";
import {
  flipCard,
  toggleFaceDown,
  addCounter,
  COUNTER_KINDS,
  setTopRevealed,
  draw,
  move,
  nextTurn,
  setLife,
  shuffleLibrary,
  toggleTap,
  untapAll,
  type GameState,
  type Instance,
  type Zone,
} from "@/core/playtest/game";
import { ArrowLeft } from "@/components/icons/arrow-left";
import { ChevronDown } from "@/components/icons/chevron-down";
import { Flag } from "@/components/icons/flag";

// ---------- top bar ----------

export function TopBar({
  game,
  deck,
  update,
  onNewGame,
  onTool,
  onHelp,
}: {
  game: GameState;
  deck: { id: string; name: string };
  update: (fn: (g: GameState) => GameState) => void;
  onNewGame: () => void;
  onTool: (t: "search" | "scry" | "mill" | "tokens") => void;
  onHelp: () => void;
}) {
  const playing = game.stage === "playing";
  return (
    <div className="flex shrink-0 items-center gap-2 text-sm">
      <Link href={`/decks/${deck.id}`} aria-label={`Back to ${deck.name}`} className="btn font-bold">
        <ArrowLeft size={16} aria-hidden />
        Deck
      </Link>
      <span className="rounded-md bg-foreground/10 px-3 py-1.5 font-semibold tabular-nums">Turn {game.turn}</span>
      <BarButton primary disabled={!playing} onClick={() => update(nextTurn)} hint="N">
        Next turn
      </BarButton>
      <TableMenu game={game} update={update} onNewGame={onNewGame} onTool={onTool} onHelp={onHelp} />
      <span className="ml-auto flex items-center gap-1" aria-label="Life total">
        <BarButton onClick={() => update((g) => setLife(g, g.life - 1))} label="Lose 1 life">
          −
        </BarButton>
        <span className="display min-w-14 text-center text-3xl leading-none tabular-nums text-accent">{game.life}</span>
        <BarButton onClick={() => update((g) => setLife(g, g.life + 1))} label="Gain 1 life">
          +
        </BarButton>
      </span>
      {/* The table covers the site footer, so the credit sits here. */}
      <a href="https://scryfall.com" target="_blank" rel="noopener noreferrer" className="hidden text-xs opacity-60 hover:underline lg:inline">
        Card data and images: Scryfall
      </a>
    </div>
  );
}

/** Everything but Next turn, one click away. Closes on picking, clicking elsewhere, or Esc. */
export function TableMenu({
  game,
  update,
  onNewGame,
  onTool,
  onHelp,
}: {
  game: GameState;
  update: (fn: (g: GameState) => GameState) => void;
  onNewGame: () => void;
  onTool: (t: "search" | "scry" | "mill" | "tokens") => void;
  onHelp: () => void;
}) {
  const [open, setOpen] = useState(false);
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const away = (e: PointerEvent) => {
      if (!box.current?.contains(e.target as Node)) setOpen(false);
    };
    const esc = (e: KeyboardEvent) => e.key === "Escape" && setOpen(false);
    document.addEventListener("pointerdown", away);
    document.addEventListener("keydown", esc);
    return () => {
      document.removeEventListener("pointerdown", away);
      document.removeEventListener("keydown", esc);
    };
  }, [open]);
  const playing = game.stage === "playing";
  const item = (label: string, hint: string | null, disabled: boolean, onPick: () => void) => (
    <button
      type="button"
      role="menuitem"
      disabled={disabled}
      onClick={() => {
        setOpen(false);
        onPick();
      }}
      className="flex min-h-9 w-full items-center justify-between gap-4 px-3 text-left text-sm hover:bg-foreground/10 disabled:opacity-40"
    >
      {label}
      {hint && <kbd aria-hidden className="rounded border border-current/30 px-1 text-[11px] font-normal opacity-75">{hint}</kbd>}
    </button>
  );
  return (
    <div ref={box} className="relative">
      <button type="button" className="btn" aria-haspopup="menu" aria-expanded={open} onClick={() => setOpen(!open)}>
        Actions
        <ChevronDown size={16} aria-hidden />
      </button>
      {open && (
        <div role="menu" className="panel absolute left-0 z-50 mt-1 w-56 overflow-hidden bg-panel-raised py-1 shadow-2xl">
          {item("Untap all", "U", !playing, () => update(untapAll))}
          {item("Draw", "D", !playing, () => update((g) => draw(g)))}
          {item("Shuffle library", "S", false, () => update(shuffleLibrary))}
          <div className="my-1 border-t border-foreground/15" />
          {item("Search library", "L", !playing, () => onTool("search"))}
          {item("Scry / surveil", "Y", !playing, () => onTool("scry"))}
          {item("Mill", "M", !playing, () => onTool("mill"))}
          {item("Tokens", "K", !playing, () => onTool("tokens"))}
          <label className="flex min-h-9 items-center gap-2 px-3 text-sm hover:bg-foreground/10" title="Keep the library's top card face up">
            <input type="checkbox" checked={!!game.topRevealed} onChange={(e) => update((g) => setTopRevealed(g, e.target.checked))} />
            Top card face up
          </label>
          <div className="my-1 border-t border-foreground/15" />
          {item("Keyboard shortcuts", "?", false, onHelp)}
          {item("New game", null, false, onNewGame)}
        </div>
      )}
    </div>
  );
}

export function BarButton({
  onClick,
  disabled,
  hint,
  label,
  primary,
  children,
}: {
  onClick: () => void;
  disabled?: boolean;
  hint?: string;
  label?: string;
  primary?: boolean;
  children: React.ReactNode;
}) {
  // A text button names itself; the shortcut key is announced as a shortcut, not as part of the name.
  const name = label ?? (typeof children === "string" ? children : undefined);
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={disabled}
      aria-label={name}
      aria-keyshortcuts={hint}
      title={hint ? `${name ?? ""} (${hint})`.trim() : name}
      className={`btn ${primary ? "btn-accent" : ""}`}
    >
      {children}
      {hint && <kbd aria-hidden className="rounded border border-current/30 px-1 text-[11px] font-normal opacity-75">{hint}</kbd>}
    </button>
  );
}

/** Right-click menu on a battlefield card: tap, counters, and moves to other zones. */
export function CardMenu({
  game,
  at,
  update,
  onMove,
  onFlag,
  onClose,
}: {
  game: GameState;
  at: { iid: string; x: number; y: number };
  update: (fn: (g: GameState) => GameState) => void;
  onMove: (iid: string, to: Zone, opts?: Parameters<typeof move>[3]) => void;
  onFlag: (inst: Instance) => void;
  onClose: () => void;
}) {
  const { iid } = at;
  const p = game.battlefield[iid];
  const inst = game.cards[iid];
  const [custom, setCustom] = useState("");
  const kinds = [...new Set([...COUNTER_KINDS, ...Object.keys(p?.counters ?? {})])];
  const go = (to: Zone, opts?: Parameters<typeof move>[3]) => {
    onMove(iid, to, opts);
    onClose();
  };
  // Keep the menu on screen.
  const left = Math.max(8, Math.min(at.x, window.innerWidth - 250));
  const top = Math.max(8, Math.min(at.y, window.innerHeight - 440));
  return (
    <>
      <div
        className="fixed inset-0 z-[46]"
        onClick={onClose}
        onContextMenu={(e) => {
          e.preventDefault();
          onClose();
        }}
      />
      <div role="menu" aria-label={`${inst.name} actions`} className="fixed z-50 w-60 rounded-lg border border-foreground/20 bg-background p-2 text-sm shadow-xl" style={{ left, top }}>
        <p className="truncate px-1 pb-1 font-semibold">{tableName(inst)}</p>
        <MenuItem
          onClick={() => {
            update((g) => toggleTap(g, iid));
            onClose();
          }}
        >
          {p?.tapped ? "Untap" : "Tap"}
        </MenuItem>
        {inst.back && !inst.faceDown && (
          <MenuItem
            onClick={() => {
              update((g) => flipCard(g, iid));
              onClose();
            }}
          >
            ⇄ Flip to {inst.flipped ? "front" : "back"} (X)
          </MenuItem>
        )}
        <MenuItem
          onClick={() => {
            update((g) => toggleFaceDown(g, iid));
            onClose();
          }}
        >
          {inst.faceDown ? "Turn face up (Z)" : "Turn face down (Z)"}
        </MenuItem>
        {!inst.token && (
          <MenuItem
            onClick={() => {
              onFlag(inst);
              onClose();
            }}
          >
            <Flag size={14} aria-hidden className="shrink-0" />
            Flag as underperformer (F)
          </MenuItem>
        )}
        <p className="mt-1 px-1 text-xs font-semibold opacity-60">Counters</p>
        {kinds.map((k) => (
          <div key={k} className="flex items-center gap-1 px-1">
            <span className="flex-1 truncate">{k}</span>
            <span className="w-6 text-center tabular-nums">{p?.counters?.[k] ?? 0}</span>
            <MenuButton label={`Remove a ${k} counter`} onClick={() => update((g) => addCounter(g, iid, k, -1))}>
              −
            </MenuButton>
            <MenuButton label={`Add a ${k} counter`} onClick={() => update((g) => addCounter(g, iid, k, 1))}>
              +
            </MenuButton>
          </div>
        ))}
        <form
          className="mt-1 flex gap-1 px-1"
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
            className="min-w-0 flex-1 rounded border border-foreground/20 bg-background px-2 py-1 text-xs"
          />
          <MenuButton label="Add that counter" submit>
            +
          </MenuButton>
        </form>
        <p className="mt-2 px-1 text-xs font-semibold opacity-60">Move to</p>
        <div className="grid grid-cols-2 gap-1">
          <MenuItem onClick={() => go("hand")}>Hand</MenuItem>
          <MenuItem onClick={() => go("graveyard")}>Graveyard</MenuItem>
          <MenuItem onClick={() => go("exile")}>Exile</MenuItem>
          <MenuItem onClick={() => go("library", { library: "top" })}>Library top</MenuItem>
          <MenuItem onClick={() => go("library", { library: "bottom" })}>Library bottom</MenuItem>
          {inst.commander && <MenuItem onClick={() => go("command")}>Command zone</MenuItem>}
        </div>
      </div>
    </>
  );
}

export function MenuItem({ onClick, children }: { onClick: () => void; children: React.ReactNode }) {
  return (
    <button type="button" role="menuitem" onClick={onClick} className="block min-h-8 w-full rounded px-2 text-left hover:bg-foreground/10">
      {children}
    </button>
  );
}

export function MenuButton({ onClick, label, submit, children }: { onClick?: () => void; label: string; submit?: boolean; children: React.ReactNode }) {
  return (
    <button
      type={submit ? "submit" : "button"}
      onClick={submit ? undefined : onClick}
      aria-label={label}
      title={label}
      className="h-7 w-7 rounded border border-foreground/20 hover:bg-foreground/10"
    >
      {children}
    </button>
  );
}

// ---------- keyboard shortcuts (6d) ----------

export const SHORTCUTS: [string, string][] = [
  ["N", "Next turn (untap all, then draw)"],
  ["U", "Untap all"],
  ["D", "Draw a card"],
  ["S", "Shuffle the library"],
  ["L", "Search the library"],
  ["Y", "Scry / surveil"],
  ["M", "Mill"],
  ["K", "Create a token"],
  ["T", "Tap or untap the card under the mouse"],
  ["+ / −", "Add or remove a +1/+1 counter on the card under the mouse"],
  ["F", "Flag the card under the mouse as an underperformer"],
  ["H", "Card under the mouse to hand"],
  ["B", "Card under the mouse to the battlefield"],
  ["G", "Card under the mouse to the graveyard"],
  ["E", "Card under the mouse to exile"],
  ["X", "Flip the card under the mouse to its other face (double-faced cards)"],
  ["Z", "Turn the card under the mouse face down or face up"],
  ["Right-click", "Card menu: counters, flip, face down, flag, moves"],
  ["Esc", "Close any panel"],
  ["?", "Show or hide this list"],
];

export function ShortcutSheet({ onClose }: { onClose: () => void }) {
  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-6" role="dialog" aria-modal="true" aria-label="Keyboard shortcuts" onClick={onClose}>
      <div className="w-full max-w-lg rounded-2xl bg-background p-5 shadow-xl" onClick={(e) => e.stopPropagation()}>
        <div className="mb-3 flex items-center justify-between">
          <h2 className="text-lg font-semibold">Keyboard shortcuts</h2>
          <button type="button" onClick={onClose} className="min-h-9 rounded-md border border-foreground/20 px-3 text-sm">
            Close (Esc)
          </button>
        </div>
        <dl className="grid grid-cols-[6rem_1fr] gap-x-4 gap-y-1.5 text-sm">
          {SHORTCUTS.map(([k, what]) => (
            <div key={k} className="contents">
              <dt>
                <kbd className="rounded border border-foreground/30 px-1.5 py-0.5 text-xs">{k}</kbd>
              </dt>
              <dd>{what}</dd>
            </div>
          ))}
        </dl>
      </div>
    </div>
  );
}
