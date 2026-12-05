"use client";

// The desktop table's zones and cards (split from playtest-table.tsx, refactor M5a).
import { useEffect, useRef, useState } from "react";
import { CardPicture, tableName } from "./card-picture";
import { inLandRow, commanderTax, pilesOf, type Pile, type GameState, type Instance } from "@/core/playtest/game";

export const DRAG_TYPE = "application/x-ctw-iid";

// ---------- cards and drop targets ----------

/** Width of the cards in the side zones. */
export const ZONE_CARD = 72;

/** A card the player can drag. `size` is the width in px. */
export function CardView({
  inst,
  size,
  tapped,
  onClick,
  onDoubleClick,
  onContextMenu,
  onPreview,
  title,
  label,
}: {
  inst: Instance;
  size: number;
  tapped?: boolean;
  onClick?: () => void;
  onDoubleClick?: () => void;
  onContextMenu?: (e: React.MouseEvent) => void;
  onPreview: (c: Instance | null) => void;
  title?: string;
  /** What a screen reader says, when it should say more than the name (piles). */
  label?: string;
}) {
  return (
    <button
      type="button"
      draggable
      onDragStart={(e) => {
        e.dataTransfer.setData(DRAG_TYPE, inst.iid);
        e.dataTransfer.effectAllowed = "move";
        const r = e.currentTarget.getBoundingClientRect();
        // Remember where the card was grabbed, so it lands where it's dropped, not by its corner.
        e.dataTransfer.setData("application/x-ctw-grab", `${e.clientX - r.left},${e.clientY - r.top}`);
        onPreview(null);
      }}
      onClick={onClick}
      onDoubleClick={onDoubleClick}
      onContextMenu={
        onContextMenu
          ? (e) => {
              e.preventDefault();
              onContextMenu(e);
            }
          : undefined
      }
      onMouseEnter={() => onPreview(inst)}
      onMouseLeave={() => onPreview(null)}
      title={title ?? tableName(inst)}
      aria-label={label ?? tableName(inst)}
      style={{ width: size }}
      className={`block shrink-0 transition-transform ${tapped ? "rotate-90" : ""}`}
    >
      <CardPicture inst={inst} />
    </button>
  );
}

/** A zone that accepts dragged cards; outlined while one is over it. */
export function DropTarget({
  onDrop,
  className = "",
  children,
  label,
}: {
  onDrop: (iid: string, e: React.DragEvent) => void;
  className?: string;
  children: React.ReactNode;
  label: string;
}) {
  const [over, setOver] = useState(false);
  return (
    <div
      aria-label={label}
      className={`${className} ${over ? "outline-2 outline-dashed outline-amber-500" : ""}`}
      onDragOver={(e) => {
        if (!e.dataTransfer.types.includes(DRAG_TYPE)) return;
        e.preventDefault();
        setOver(true);
      }}
      onDragLeave={(e) => {
        if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setOver(false);
      }}
      onDrop={(e) => {
        const iid = e.dataTransfer.getData(DRAG_TYPE);
        setOver(false);
        if (!iid) return;
        e.preventDefault();
        e.stopPropagation();
        onDrop(iid, e);
      }}
    >
      {children}
    </div>
  );
}

export function ZoneLabel({ title, count, extra }: { title: string; count: number; extra?: React.ReactNode }) {
  return (
    <p className="flex items-baseline justify-between gap-1 text-xs font-semibold opacity-70">
      <span>{title}</span>
      <span className="tabular-nums">
        {extra}
        {count}
      </span>
    </p>
  );
}

// ---------- side zones ----------

export function CommandZone({ game, onDrop, onPreview }: { game: GameState; onDrop: (iid: string) => void; onPreview: (c: Instance | null) => void }) {
  const ids = game.zones.command;
  // Every commander's tax, wherever it is now. Partners need their names to tell the two apart.
  const commanders = Object.values(game.cards).filter((c) => c.commander);
  return (
    <DropTarget label="Command zone" onDrop={onDrop} className="rounded-lg border border-foreground/15 p-1.5">
      <ZoneLabel title="Command" count={ids.length} />
      {commanders.map((c) => (
        <p key={c.iid} className="truncate text-xs tabular-nums" title="Commander tax: 2 more for each time it was cast from the command zone">
          {commanders.length > 1 ? c.name.split(",")[0] : "Tax"}: <strong>{commanderTax(game, c.iid)}</strong>
        </p>
      ))}
      <div className="mt-1 flex flex-col gap-1">
        {ids.map((iid) => (
          <div key={iid}>
            <CardView inst={game.cards[iid]} size={ZONE_CARD} onPreview={onPreview} title={`${game.cards[iid].name}: drag to the battlefield to cast`} />
          </div>
        ))}
      </div>
    </DropTarget>
  );
}

export function LibraryZone({ game, onDraw, onDrop }: { game: GameState; onDraw: () => void; onDrop: (iid: string, where: "top" | "bottom") => void }) {
  const n = game.zones.library.length;
  const dragging = useDragging();
  return (
    <div className="rounded-lg border border-foreground/15 p-1.5">
      <ZoneLabel title="Library" count={n} />
      <div className="relative mt-1">
        {game.topRevealed && n > 0 ? (
          <TopCard inst={game.cards[game.zones.library[0]]} disabled={game.stage !== "playing"} onDraw={onDraw} />
        ) : (
          <button
            type="button"
            onClick={onDraw}
            disabled={!n || game.stage !== "playing"}
            title="Click to draw (D)"
            className="flex aspect-[63/88] w-[72px] items-center justify-center rounded-[4.75%/3.5%] border border-foreground/30 bg-gradient-to-br from-amber-900 to-stone-800 text-sm font-semibold text-amber-100 shadow disabled:opacity-50"
          >
            {n ? "Draw" : "Empty"}
          </button>
        )}
        {/* While dragging, the library splits into a top and a bottom drop target. */}
        {dragging && (
          <div className="absolute inset-0 flex w-[72px] flex-col overflow-hidden rounded-[4.75%/3.5%] text-xs font-semibold text-white">
            <DropTarget label="Library top" onDrop={(iid) => onDrop(iid, "top")} className="flex flex-1 items-center justify-center bg-black/50">
              Top
            </DropTarget>
            <DropTarget label="Library bottom" onDrop={(iid) => onDrop(iid, "bottom")} className="flex flex-1 items-center justify-center border-t border-white/40 bg-black/50">
              Bottom
            </DropTarget>
          </div>
        )}
      </div>

    </div>
  );
}

export function PileZone({
  title,
  zone,
  game,
  onDrop,
  onOpen,
  onPreview,
}: {
  title: string;
  zone: "graveyard" | "exile";
  game: GameState;
  onDrop: (iid: string) => void;
  onOpen: () => void;
  onPreview: (c: Instance | null) => void;
}) {
  const ids = game.zones[zone];
  const top = ids.at(-1);
  return (
    <DropTarget label={title} onDrop={onDrop} className="rounded-lg border border-foreground/15 p-1.5">
      <ZoneLabel title={title} count={ids.length} />
      <div className="mt-1">
        {top ? (
          <CardView inst={game.cards[top]} size={ZONE_CARD} onPreview={onPreview} onClick={onOpen} title={`${game.cards[top].name}: click to see all ${ids.length}`} />
        ) : (
          <div className="flex aspect-[63/88] w-[72px] items-center justify-center rounded-lg border border-dashed border-foreground/20 text-xs opacity-50">Empty</div>
        )}
      </div>
    </DropTarget>
  );
}

// ---------- battlefield ----------

export function Battlefield({
  game,
  onDrop,
  onTap,
  onPreview,
  onMenu,
}: {
  game: GameState;
  onDrop: (iid: string, at: { x: number; y: number }) => void;
  onTap: (iid: string) => void;
  onPreview: (c: Instance | null) => void;
  onMenu: (iid: string, x: number, y: number) => void;
}) {
  const area = useRef<HTMLDivElement>(null);
  // The commander's art lies faintly across the table for the whole game, wherever the commander goes.
  const art = useRef(game.cards[game.zones.command[0]]?.image?.replace("/normal/", "/art_crop/") ?? null);
  const ids = game.zones.battlefield;
  // Tokens play in the free area like any other permanent; only lands get their own row.
  const lands = ids.filter((iid) => inLandRow(game.cards[iid]));
  const others = ids.filter((iid) => !inLandRow(game.cards[iid]));

  // A click (or Enter on the focused card) taps or untaps the next card in the pile, so there's nothing to aim at. The top card stays put as a pile
  // shrinks (the depth behind it never changes the width), so repeated clicks keep landing on the same pile.
  const pileRow = (label: string, count: number, piles: Pile[]) => (
    <div className="flex min-h-[120px] items-end gap-2 overflow-x-auto border-t border-foreground/10 px-2 py-2">
      <span className="self-center text-xs font-semibold opacity-60">
        {label} {count}
      </span>
      {piles.map((pile) => {
        const iid = pile.ids[0];
        const inst = game.cards[iid];
        return (
          <div key={pile.key} className={`enter relative shrink-0 pl-2 ${pile.tapped ? "mx-3" : ""}`}>
            {pile.ids.slice(1, 3).map((behind, i) => (
              <div key={behind} aria-hidden className={`pointer-events-none absolute top-0 w-[72px] ${pile.tapped ? "rotate-90" : ""}`} style={{ left: 4 - i * 4 }}>
                <CardPicture inst={inst} />
              </div>
            ))}
            <div className="relative">
              <CardView
                inst={inst}
                size={72}
                tapped={pile.tapped}
                onClick={() => onTap(iid)}
                onContextMenu={(e) => onMenu(iid, e.clientX, e.clientY)}
                label={`${pile.ids.length} × ${tableName(inst)}, ${pile.tapped ? "tapped" : "untapped"}`}
                onPreview={onPreview}
                title={`${pile.ids.length} × ${tableName(inst)}: click to ${pile.tapped ? "untap" : "tap"} one, right-click for counters and moves`}
              />
              <CounterBadges counters={game.battlefield[iid]?.counters} />
            </div>
            {pile.ids.length > 1 && <span className="pointer-events-none absolute -top-2 right-0 z-10 rounded bg-black/80 px-1.5 text-xs font-semibold text-white">×{pile.ids.length}</span>}
          </div>
        );
      })}
    </div>
  );

  return (
    <DropTarget
      label="Battlefield"
      className="felt flex min-w-0 flex-1 flex-col rounded-xl border border-foreground/15"
      onDrop={(iid, e) => {
        const r = area.current!.getBoundingClientRect();
        const [gx, gy] = (e.dataTransfer.getData("application/x-ctw-grab") || "0,0").split(",").map(Number);
        onDrop(iid, { x: ((e.clientX - gx - r.left) / r.width) * 100, y: ((e.clientY - gy - r.top) / r.height) * 100 });
      }}
    >
      {/* Free area: cards stay exactly where they're dropped. */}
      <div ref={area} className="relative min-h-0 flex-1">
        {art.current && <img aria-hidden src={art.current} alt="" draggable={false} className="pointer-events-none absolute inset-0 h-full w-full rounded-t-xl object-cover opacity-[0.16]" />}
        {others.length === 0 && <p className="absolute inset-0 flex items-center justify-center text-sm opacity-70">Drag cards here to play them, or double-click a card in your hand</p>}
        {others.map((iid) => {
          const p = game.battlefield[iid];
          return (
            <div key={iid} className="enter absolute" style={{ left: `${p.x}%`, top: `${p.y}%` }}>
              <CardView
                inst={game.cards[iid]}
                size={100}
                tapped={p.tapped}
                onClick={() => onTap(iid)}
                onContextMenu={(e) => onMenu(iid, e.clientX, e.clientY)}
                onPreview={onPreview}
                title={`${tableName(game.cards[iid])}: click to tap, right-click for counters, flip and moves`}
              />
              <CounterBadges counters={p.counters} />
            </div>
          );
        })}
      </div>
      {/* Lands row, grouped automatically. */}
      {pileRow("Lands", lands.length, pilesOf(game, lands))}
    </DropTarget>
  );
}

/** The hovered card, big, on the side away from the mouse. It's only there while hovering and takes no clicks, so the field keeps the room. */
export function HoverPreview({ card, onLeave }: { card: Instance | null; onLeave: () => void }) {
  const [side, setSide] = useState<"left" | "right">("right");
  useEffect(() => {
    const onMove = (e: MouseEvent) => {
      setSide(e.clientX < window.innerWidth / 2 ? "right" : "left");
      // A card that left its spot under a still mouse never gets its mouse-leave.
      if (!(e.target as Element).closest?.("[draggable=true]")) onLeave();
    };
    window.addEventListener("mousemove", onMove);
    return () => window.removeEventListener("mousemove", onMove);
  }, [onLeave]);
  if (!card) return null;
  return (
    <div aria-hidden className={`pointer-events-none fixed top-14 z-[60] w-[270px] ${side === "left" ? "left-3" : "right-3"}`}>
      <CardPicture inst={card} reveal className="shadow-2xl" />
      {(card.faceDown || card.back) && (
        <p className="mt-1 rounded bg-black/80 px-2 py-1 text-center text-xs text-white">
          {card.faceDown ? "Face down: only you see this face. Z turns it up." : `${card.flipped ? "Back" : "Front"} face. X flips it.`}
        </p>
      )}
    </div>
  );
}

// ---------- hand ----------

export function Hand({
  game,
  onDrop,
  onPreview,
  onBottom,
  onPlay,
}: {
  game: GameState;
  onDrop: (iid: string) => void;
  onPreview: (c: Instance | null) => void;
  onBottom: (iid: string) => void;
  onPlay: (iid: string) => void;
}) {
  const ids = game.zones.hand;
  const choosing = game.stage === "bottom";
  return (
    <DropTarget label="Hand" onDrop={onDrop} className="shrink-0 rounded-lg border border-foreground/15 px-2 py-1">
      <ZoneLabel
        title={choosing ? `Hand: click ${game.toBottom} more to put on the bottom` : "Hand"}
        count={ids.length}
      />
      {/* A big hand overlaps rather than running off the screen; hovering a card brings it forward. */}
      <div className={`hand mt-0.5 flex min-h-[126px] items-end gap-1 ${ids.length > 9 ? "[&>*:not(:first-child)]:-ml-[calc(var(--overlap))] [&>*:hover]:z-10" : ""} ${choosing ? "rounded ring-2 ring-amber-500" : ""}`} style={{ ["--overlap" as string]: `${Math.min(75, Math.max(0, 90 - 800 / ids.length))}px` }}>
        {ids.map((iid) => (
          <CardView
            key={iid}
            inst={game.cards[iid]}
            size={90}
            onPreview={onPreview}
            onClick={choosing ? () => onBottom(iid) : undefined}
            onDoubleClick={choosing ? undefined : () => onPlay(iid)}
            title={choosing ? `Put ${game.cards[iid].name} on the bottom` : `${tableName(game.cards[iid])}: drag to play (or double-click)${game.cards[iid].back ? ", X flips it" : ""}`}
          />
        ))}
      </div>
    </DropTarget>
  );
}

/** True while one of our cards is being dragged (some drop targets only appear then). */
export function useDragging() {
  const [dragging, setDragging] = useState(false);
  useEffect(() => {
    const start = (e: DragEvent) => e.dataTransfer?.types.includes(DRAG_TYPE) && setDragging(true);
    // Capture, because a drop target stops the drop from bubbling and a card that changed zones takes its dragend with it.
    // A beat later, so the Library's Top / Bottom targets are still there to receive the drop.
    const stop = () => setTimeout(() => setDragging(false), 0);
    window.addEventListener("dragstart", start);
    window.addEventListener("dragend", stop, true);
    window.addEventListener("drop", stop, true);
    return () => {
      window.removeEventListener("dragstart", start);
      window.removeEventListener("dragend", stop, true);
      window.removeEventListener("drop", stop, true);
    };
  }, []);
  return dragging;
}

// ---------- library top card, counters and card menu (6b) ----------

/** The library's top card shown face up ("Top face up"); still click to draw it. */
export function TopCard({ inst, disabled, onDraw }: { inst: Instance; disabled: boolean; onDraw: () => void }) {
  return (
    <button type="button" onClick={onDraw} disabled={disabled} title={`Top card: ${inst.name} (click to draw)`} className="block w-[72px]">
      {inst.image ? (
        <img src={inst.image} alt={inst.name} draggable={false} className="w-full rounded-[4.75%/3.5%] shadow ring-2 ring-amber-400" />
      ) : (
        <span className="flex aspect-[63/88] items-center justify-center rounded-lg border p-1 text-center text-[10px]">{inst.name}</span>
      )}
    </button>
  );
}

/** Counter pills on a card (labels only; change counters from the right-click menu or the + / - keys). */
export function CounterBadges({ counters }: { counters?: Record<string, number> }) {
  const list = Object.entries(counters ?? {});
  if (!list.length) return null;
  return (
    <span className="pointer-events-none absolute bottom-1 left-1 flex flex-col items-start gap-0.5">
      {list.map(([k, n]) => (
        <span key={k} className="rounded bg-black/85 px-1.5 text-[11px] font-semibold text-white tabular-nums">
          {k === "+1/+1" ? `+${n}/+${n}` : k === "-1/-1" ? `-${n}/-${n}` : `${n} ${k}`}
        </span>
      ))}
    </span>
  );
}
