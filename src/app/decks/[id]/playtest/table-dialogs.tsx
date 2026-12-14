"use client";

// The desktop table's dialogs: opening hand, zone viewer, library search, scry, mill, tokens (split from playtest-table.tsx, refactor M5a).
import { useState } from "react";
import { tokenImage, type DeckToken } from "@/lib/deck/tokens";
import { CardPicture, tableName } from "./card-picture";
import {
  createToken,
  mill,
  resolveScry,
  topCards,
  type ScryChoice,
  move,
  shuffleLibrary,
  type GameState,
  type Instance,
  type Zone,
} from "@/core/playtest/game";
import { CardView } from "./table-zones";

// ---------- dialogs ----------

/** Graveyard or exile, all cards, each with quick moves (and draggable to any zone). */
export function ZoneViewer({
  zone,
  game,
  onClose,
  onMove,
  onPreview,
  onInspect,
}: {
  zone: Zone;
  game: GameState;
  onClose: () => void;
  onMove: (iid: string, to: Zone, opts?: Parameters<typeof move>[3]) => void;
  onPreview: (c: Instance | null) => void;
  onInspect?: (iid: string) => void;
}) {
  const ids = [...game.zones[zone]].reverse(); // newest first
  const title = zone === "graveyard" ? "Graveyard" : zone === "exile" ? "Exile" : zone;
  return (
    <div className={`fixed inset-x-0 bottom-0 z-50 overflow-y-auto border-t border-foreground/20 bg-background/95 p-4 shadow-2xl backdrop-blur ${onInspect ? "max-h-[85dvh]" : "max-h-[55vh]"}`} role="dialog" aria-label={title}>
      <div className="mb-3 flex items-center justify-between">
        <h2 className="font-semibold">
          {title} ({ids.length})
        </h2>
        <button type="button" onClick={onClose} className="btn">
          {onInspect ? "Close" : "Close (Esc)"}
        </button>
      </div>
      {ids.length === 0 ? (
        <p className="text-sm opacity-60">Empty.</p>
      ) : (
        <ul className={onInspect ? "grid grid-cols-3 gap-2" : "flex flex-wrap gap-3"}>
          {ids.map((iid) => (
            <li key={iid} className={`flex flex-col gap-1 ${onInspect ? "" : "w-[120px]"}`}>
              <ListCard inst={game.cards[iid]} size={120} onPreview={onPreview} onInspect={onInspect} />
              {/* Touch layouts: a tap on the card opens its sheet, with these same moves in bigger buttons. */}
              {!onInspect && (
                <div className="grid grid-cols-2 gap-1 text-[11px]">
                  <MiniButton onClick={() => onMove(iid, "hand")}>Hand</MiniButton>
                  <MiniButton onClick={() => onMove(iid, "battlefield")}>Play</MiniButton>
                  <MiniButton onClick={() => onMove(iid, "library", { library: "top" })}>Lib top</MiniButton>
                  <MiniButton onClick={() => onMove(iid, zone === "graveyard" ? "exile" : "graveyard")}>{zone === "graveyard" ? "Exile" : "Graveyard"}</MiniButton>
                </div>
              )}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

/** A card in a zone list: draggable with a mouse; on touch layouts a tap shows it big. */
export function ListCard({ inst, size, onPreview, onInspect }: { inst: Instance; size: number; onPreview: (c: Instance | null) => void; onInspect?: (iid: string) => void }) {
  if (!onInspect) return <CardView inst={inst} size={size} onPreview={onPreview} />;
  return (
    <button type="button" onClick={() => onInspect(inst.iid)} aria-label={`See ${tableName(inst)}`} className="block w-full">
      <CardPicture inst={inst} />
    </button>
  );
}

export function MiniButton({ onClick, children }: { onClick: () => void; children: React.ReactNode }) {
  return (
    <button type="button" onClick={onClick} className="min-h-7 rounded border border-foreground/20 px-1 hover:bg-foreground/10 [@media(pointer:coarse),(max-width:767px)]:min-h-11">
      {children}
    </button>
  );
}

// ---------- library tools (6b) ----------

/** Search the library (a tutor): every card, alphabetical so the order stays secret, then shuffle. */
export function LibrarySearch({
  game,
  update,
  onMove,
  onPreview,
  onInspect,
  onClose,
}: {
  game: GameState;
  update: (fn: (g: GameState) => GameState) => void;
  onMove: (iid: string, to: Zone, opts?: Parameters<typeof move>[3]) => void;
  onPreview: (c: Instance | null) => void;
  onInspect?: (iid: string) => void;
  onClose: () => void;
}) {
  const [q, setQ] = useState("");
  const needle = q.trim().toLowerCase();
  const ids = game.zones.library
    .filter((iid) => !needle || game.cards[iid].name.toLowerCase().includes(needle) || game.cards[iid].typeLine.toLowerCase().includes(needle))
    .sort((a, b) => game.cards[a].name.localeCompare(game.cards[b].name));
  return (
    <div className={`fixed inset-x-0 bottom-0 z-50 overflow-y-auto border-t border-foreground/20 bg-background/95 p-4 shadow-2xl backdrop-blur ${onInspect ? "max-h-[92dvh]" : "max-h-[70vh]"}`} role="dialog" aria-label="Search library">
      <div className="mb-3 flex flex-wrap items-center gap-2">
        <h2 className="font-semibold">Search library ({game.zones.library.length})</h2>
        <input
          // A phone's keyboard shouldn't jump up and cover the list before it's wanted.
          autoFocus={!onInspect}
          value={q}
          onChange={(e) => setQ(e.target.value)}
          placeholder={onInspect ? "Name or type" : "Filter by name or type, e.g. forest, creature"}
          aria-label="Filter"
          // 16 px text on touch layouts: iPhones zoom the page when focusing anything smaller.
          className={`min-h-9 min-w-0 flex-1 rounded-md border border-foreground/20 bg-background px-3 ${onInspect ? "basis-full text-base" : "text-sm"}`}
        />
        <button
          type="button"
          onClick={() => {
            update(shuffleLibrary);
            onClose();
          }}
          className="btn btn-accent"
        >
          Shuffle and close
        </button>
        <button type="button" onClick={onClose} className="min-h-9 rounded-md border border-foreground/20 px-3 text-sm">
          Close without shuffling
        </button>
      </div>
      <ul className={onInspect ? "grid grid-cols-3 gap-2" : "flex flex-wrap gap-3"}>
        {ids.map((iid) => (
          <li key={iid} className={`flex flex-col gap-1 ${onInspect ? "" : "w-[110px]"}`}>
            <ListCard inst={game.cards[iid]} size={110} onPreview={onPreview} onInspect={onInspect} />
            {!onInspect && (
              <div className="grid grid-cols-2 gap-1 text-[11px]">
                <MiniButton onClick={() => onMove(iid, "hand")}>Hand</MiniButton>
                <MiniButton onClick={() => onMove(iid, "battlefield")}>Play</MiniButton>
                <MiniButton onClick={() => onMove(iid, "graveyard")}>Graveyard</MiniButton>
                <MiniButton onClick={() => onMove(iid, "library", { library: "top" })}>Top</MiniButton>
              </div>
            )}
          </li>
        ))}
        {ids.length === 0 && <li className="text-sm opacity-60">No cards match.</li>}
      </ul>
    </div>
  );
}

/** Scry or surveil N: look at the top N, choose top / bottom / graveyard for each, and order the ones on top. */
/** A number you change with big buttons, for touch layouts; a typed box otherwise. */
export function CountInput({ compact, value, min, max, onChange }: { compact: boolean; value: number; min: number; max: number; onChange: (n: number) => void }) {
  const set = (n: number) => onChange(Math.max(min, Math.min(max, n)));
  if (!compact)
    return <input type="number" min={min} max={max} value={value} onChange={(e) => set(Number(e.target.value) || min)} className="w-16 rounded-md border border-foreground/20 bg-background px-2 py-1" autoFocus />;
  return (
    <span className="inline-flex items-center gap-1">
      <button type="button" aria-label="One fewer" onClick={() => set(value - 1)} className="btn h-12 w-12 p-0 text-lg">
        −
      </button>
      <span className="w-9 text-center text-xl font-semibold tabular-nums">{value}</span>
      <button type="button" aria-label="One more" onClick={() => set(value + 1)} className="btn h-12 w-12 p-0 text-lg">
        +
      </button>
    </span>
  );
}

export function CountField({ compact, children }: { compact: boolean; children: React.ReactNode }) {
  return compact ? <div className="flex items-center gap-2 text-sm">{children}</div> : <label className="flex items-center gap-2 text-sm">{children}</label>;
}

export function ScryDialog({ compact, game, update, onClose }: { compact: boolean; game: GameState; update: (fn: (g: GameState) => GameState) => void; onClose: () => void }) {
  const [count, setCount] = useState(1);
  const [order, setOrder] = useState<string[] | null>(null);
  const [choice, setChoice] = useState<Record<string, ScryChoice>>({});
  const nudge = (i: number, by: number) =>
    setOrder((o) => {
      if (!o) return o;
      const j = i + by;
      if (j < 0 || j >= o.length) return o;
      const next = [...o];
      [next[i], next[j]] = [next[j], next[i]];
      return next;
    });
  return (
    <div className={`fixed inset-0 z-50 flex justify-center bg-black/60 ${compact ? "items-end" : "items-center p-6"}`} role="dialog" aria-modal="true" aria-label="Scry or surveil">
      <div className={`w-full max-w-4xl overflow-y-auto bg-background shadow-xl ${compact ? "max-h-[92dvh] rounded-t-2xl p-3" : "max-h-full rounded-2xl p-5"}`}>
        {!order ? (
          <form
            className="flex flex-wrap items-center gap-3"
            onSubmit={(e) => {
              e.preventDefault();
              const top = topCards(game, count);
              setOrder(top);
              setChoice(Object.fromEntries(top.map((iid) => [iid, "top" as ScryChoice])));
            }}
          >
            <h2 className="text-lg font-semibold">Scry / surveil</h2>
            {/* Not a label on touch layouts: tapping its words would press the first button inside. */}
            <CountField compact={compact}>
              Look at the top
              <CountInput compact={compact} value={count} min={1} max={20} onChange={setCount} />
              cards
            </CountField>
            <button type="submit" className={`btn btn-accent ${compact ? "min-h-12 flex-1" : ""}`}>
              Look
            </button>
            <button type="button" onClick={onClose} className={`btn ${compact ? "min-h-12 flex-1" : ""}`}>
              Cancel
            </button>
          </form>
        ) : (
          <>
            <h2 className="text-lg font-semibold">Top {order.length}: choose where each goes</h2>
            <p className="text-sm opacity-70">{compact ? "Cards kept on top go back in this order, 1st on top. Graveyard = surveil." : "Cards kept on top go back in this order, leftmost on top. Graveyard = surveil."}</p>
            <ul className={compact ? "mt-3 grid grid-cols-2 gap-3" : "mt-3 flex flex-wrap gap-3"}>
              {order.map((iid, i) => (
                <li key={iid} className={`flex flex-col gap-1 ${compact ? "" : "w-[130px]"}`}>
                  {compact && <span className="text-sm font-semibold tabular-nums">{["1st", "2nd", "3rd"][i] ?? `${i + 1}th`}</span>}
                  {game.cards[iid].image ? (
                    <img src={game.cards[iid].image!} alt={game.cards[iid].name} className="w-full rounded-[4.75%/3.5%] shadow" />
                  ) : (
                    <span className="flex aspect-[63/88] items-center justify-center rounded-lg border p-2 text-center text-xs">{game.cards[iid].name}</span>
                  )}
                  <select
                    value={choice[iid]}
                    onChange={(e) => setChoice((c) => ({ ...c, [iid]: e.target.value as ScryChoice }))}
                    aria-label={`Where ${game.cards[iid].name} goes`}
                    className={`rounded-md border border-foreground/20 bg-background px-1 ${compact ? "min-h-11 text-base" : "min-h-9 text-sm"}`}
                  >
                    <option value="top">Top</option>
                    <option value="bottom">Bottom</option>
                    <option value="graveyard">Graveyard</option>
                  </select>
                  <div className="grid grid-cols-2 gap-1 text-xs">
                    <MiniButton onClick={() => nudge(i, -1)}>{compact ? "Move up" : "Earlier"}</MiniButton>
                    <MiniButton onClick={() => nudge(i, 1)}>{compact ? "Move down" : "Later"}</MiniButton>
                  </div>
                </li>
              ))}
            </ul>
            <div className="sticky bottom-0 mt-4 flex justify-end gap-2 bg-background py-1">
              <button type="button" onClick={onClose} className={`btn ${compact ? "min-h-12 flex-1" : ""}`}>
                Cancel (leave as is)
              </button>
              <button
                type="button"
                onClick={() => {
                  update((g) => resolveScry(g, order, choice));
                  onClose();
                }}
                className={`btn btn-accent ${compact ? "min-h-12 flex-1" : ""}`}
              >
                Done
              </button>
            </div>
          </>
        )}
      </div>
    </div>
  );
}

export function MillDialog({ compact, game, update, onClose }: { compact: boolean; game: GameState; update: (fn: (g: GameState) => GameState) => void; onClose: () => void }) {
  const [count, setCount] = useState(1);
  return (
    <div className={`fixed inset-0 z-50 flex justify-center bg-black/60 ${compact ? "items-end" : "items-center p-6"}`} role="dialog" aria-modal="true" aria-label="Mill">
      <form
        className={`flex flex-wrap items-center gap-3 bg-background shadow-xl ${compact ? "w-full rounded-t-2xl p-3" : "rounded-2xl p-5"}`}
        onSubmit={(e) => {
          e.preventDefault();
          update((g) => mill(g, count));
          onClose();
        }}
      >
        <h2 className="text-lg font-semibold">Mill</h2>
        <CountField compact={compact}>
          Put the top
          <CountInput compact={compact} value={count} min={1} max={Math.max(1, game.zones.library.length)} onChange={setCount} />
          {compact ? "cards" : "cards into the graveyard"}
        </CountField>
        <button type="submit" className={`btn btn-accent ${compact ? "min-h-12 flex-1" : ""}`}>
          Mill
        </button>
        <button type="button" onClick={onClose} className={`btn ${compact ? "min-h-12 flex-1" : ""}`}>
          Cancel
        </button>
      </form>
    </div>
  );
}

// ---------- tokens (6c) ----------

/** The deck's tokens (from its cards) to put onto the battlefield, plus any other token by name. */
export function TokenPicker({
  compact,
  tokens,
  update,
  place,
  onClose,
}: {
  compact: boolean;
  tokens: DeckToken[];
  update: (fn: (g: GameState) => GameState) => void;
  /** The phone layout's next free spot in the play area (the desktop table picks its own). */
  place: (g: GameState) => { x: number; y: number } | undefined;
  onClose: () => void;
}) {
  const [name, setName] = useState("");
  const [made, setMade] = useState<string | null>(null);
  const make = (spec: { name: string; image: string | null; typeLine: string }) => {
    update((g) => createToken(g, spec, place(g)));
    setMade(spec.name);
  };
  return (
    <div className={`fixed inset-x-0 bottom-0 z-50 overflow-y-auto border-t border-foreground/20 bg-background/95 p-4 shadow-2xl backdrop-blur ${compact ? "max-h-[85dvh]" : "max-h-[60vh]"}`} role="dialog" aria-label="Tokens">
      <div className="mb-3 flex flex-wrap items-center gap-2">
        <h2 className={`font-semibold ${compact ? "mr-auto" : ""}`}>Create a token</h2>
        {compact && (
          <button type="button" onClick={onClose} className="btn min-h-11">
            Close
          </button>
        )}
        {made && <span className={`text-sm opacity-70 ${compact ? "basis-full" : ""}`}>Made a {made}. {compact ? "Tap" : "Click"} again for another.</span>}
        <form
          className={compact ? "flex basis-full gap-2" : "ml-auto flex gap-2"}
          onSubmit={(e) => {
            e.preventDefault();
            if (name.trim()) make({ name: name.trim(), image: null, typeLine: "Token" });
            setName("");
          }}
        >
          <input
            value={name}
            onChange={(e) => setName(e.target.value)}
            placeholder="Other token, e.g. 1/1 Soldier"
            maxLength={40}
            aria-label="Other token name"
            className={`rounded-md border border-foreground/20 bg-background px-3 ${compact ? "min-h-11 min-w-0 flex-1 text-base" : "min-h-9 text-sm"}`}
          />
          <button type="submit" className={`btn ${compact ? "min-h-11" : ""}`}>
            Create
          </button>
        </form>
        {!compact && (
          <button type="button" onClick={onClose} className="btn">
            Close (Esc)
          </button>
        )}
      </div>
      {tokens.length === 0 ? (
        <p className="text-sm opacity-60">No cards in this deck make tokens. Use “Other token” for anything else.</p>
      ) : (
        <ul className={compact ? "grid grid-cols-3 gap-2" : "flex flex-wrap gap-3"}>
          {tokens.map((t) => (
            <li key={t.token_id}>
              <button
                type="button"
                onClick={() => make({ name: t.name, image: tokenImage(t.token_id), typeLine: t.type_line })}
                title={`Create a ${t.name}`}
                className={`block text-left text-xs ${compact ? "w-full" : "w-[110px]"}`}
              >
                {/* A fixed card shape, so the button is big while the picture loads. */}
                <img src={tokenImage(t.token_id)} alt={t.name} loading="lazy" draggable={false} style={{ aspectRatio: "63 / 88" }} className="w-full rounded-[4.75%/3.5%] shadow hover:ring-2 hover:ring-amber-400" />
                <span className="mt-1 block font-medium">{t.name}</span>
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
