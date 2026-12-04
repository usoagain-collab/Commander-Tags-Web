"use client";

// The phone table's pieces: card press handling, tiles, zone chips, pile rows and the hand (split from phone-table.tsx, refactor M5a).
import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import { CardPicture, tableName } from "./card-picture";
import { putOnBottom, toggleTap, type GameState, type Instance, pilesOf } from "@/core/playtest/game";
import { move, type Zone } from "@/core/playtest/game";

export const NO_CALLOUT ={ WebkitTouchCallout: "none" } as React.CSSProperties;

// ---------- finger (and mouse) dragging ----------

export type PressOptions = {
  iid: string;
  /** Run on a quick tap. */
  onTap?: () => void;
  /** Run on holding still for a moment. */
  onHold?: () => void;
  /** False while choosing a hand: tap and hold still work. */
  canDrag?: boolean;
};

export const DRAG_START_PX = 8;

export const HOLD_MS = 450;

/**
 * One gesture on a card: tap, hold or drag. The card follows the finger as a "ghost" above it, so the finger doesn't
 * hide where it lands. The ghost moves by writing its style directly, so a drag doesn't re-render the table.
 */
export function useCardPress(onDrop: (iid: string, target: DropName, ghost: { x: number; y: number }) => void, ghostWidth: number) {
  const [dragging, setDragging] = useState<string | null>(null);
  const [over, setOver] = useState<DropName | null>(null);
  const ghost = useRef<HTMLDivElement>(null);
  const position = useRef({ x: 0, y: 0 });
  const stopCurrent = useRef<(() => void) | null>(null);
  useEffect(() => () => stopCurrent.current?.(), []);

  const ghostAt = useCallback(
    // Its bottom edge tucks just under the fingertip: it feels held, and the card still shows above the finger.
    (x: number, y: number) => ({ x: x - ghostWidth / 2, y: y - ghostWidth * 1.4 + 8 }),
    [ghostWidth],
  );
  const place = useCallback(() => {
    if (ghost.current) ghost.current.style.transform = `translate(${position.current.x}px, ${position.current.y}px) scale(1.06)`;
  }, []);

  const press = useCallback(
    (e: React.PointerEvent, { iid, onTap, onHold, canDrag = true }: PressOptions) => {
      // One card at a time: a second finger while one is moving does nothing.
      if (e.button !== 0 || stopCurrent.current) return;
      const pointer = e.pointerId;
      const startX = e.clientX;
      const startY = e.clientY;
      let moved = false;
      let target: DropName | null = null;
      const hold = window.setTimeout(() => {
        if (moved) return;
        stop();
        onHold?.();
      }, HOLD_MS);
      const findTarget = (x: number, y: number) =>
        (document.elementFromPoint(x, y)?.closest("[data-drop]")?.getAttribute("data-drop") as DropName | null) ?? null;
      const onMove = (ev: PointerEvent) => {
        if (ev.pointerId !== pointer) return;
        if (!moved) {
          if (Math.hypot(ev.clientX - startX, ev.clientY - startY) < DRAG_START_PX) return;
          window.clearTimeout(hold);
          if (!canDrag) return;
          moved = true;
          setDragging(iid);
        }
        position.current = ghostAt(ev.clientX, ev.clientY);
        place();
        const next = findTarget(ev.clientX, ev.clientY);
        if (next !== target) {
          target = next;
          setOver(next);
        }
      };
      const onUp = (ev: PointerEvent) => {
        if (ev.pointerId !== pointer) return;
        const wasDrag = moved;
        const stillClose = Math.hypot(ev.clientX - startX, ev.clientY - startY) < DRAG_START_PX;
        const landing = findTarget(ev.clientX, ev.clientY);
        const at = ghostAt(ev.clientX, ev.clientY);
        stop();
        if (wasDrag) {
          if (landing) onDrop(iid, landing, at);
        } else if (stillClose) onTap?.();
      };
      const onCancel = (ev: PointerEvent) => {
        // The browser took the gesture over, for example to scroll the hand sideways.
        if (ev.pointerId === pointer) stop();
      };
      function stop() {
        window.clearTimeout(hold);
        window.removeEventListener("pointermove", onMove);
        window.removeEventListener("pointerup", onUp);
        window.removeEventListener("pointercancel", onCancel);
        stopCurrent.current = null;
        setDragging(null);
        setOver(null);
      }
      stopCurrent.current = stop;
      window.addEventListener("pointermove", onMove);
      window.addEventListener("pointerup", onUp);
      window.addEventListener("pointercancel", onCancel);
      position.current = ghostAt(startX, startY);
    },
    [ghostAt, onDrop, place],
  );

  // The ghost mounts when a drag starts: put it under the finger straight away.
  useLayoutEffect(() => {
    if (dragging) place();
  }, [dragging, place]);

  return { press, dragging, over, ghost };
}

/** A card you can tap, hold or drag. The whole card is the target; nothing small sits on top of it. */
export function Tile({
  inst,
  width,
  tapped,
  faded,
  panX,
  label,
  onPress,
  onTap,
  onHold,
  children,
  style,
}: {
  inst: Instance;
  width: number;
  tapped?: boolean;
  faded?: boolean;
  /** Sideways swipes scroll (the hand), so only upward moves drag the card. */
  panX?: boolean;
  label: string;
  onPress: (e: React.PointerEvent) => void;
  /** Keyboard users: Enter does what a tap does. */
  onTap?: () => void;
  onHold?: () => void;
  children?: React.ReactNode;
  style?: React.CSSProperties;
}) {
  return (
    <button
      type="button"
      aria-label={label}
      onPointerDown={onPress}
      onClick={(e) => {
        if (e.detail === 0) onTap?.();
      }}
      onContextMenu={(e) => {
        e.preventDefault();
        onHold?.();
      }}
      style={{ width, touchAction: panX ? "pan-x" : "none", ...NO_CALLOUT, ...style }}
      className={`relative block shrink-0 transition-transform duration-150 ${tapped ? "rotate-90" : ""} ${faded ? "opacity-30" : ""}`}
    >
      <CardFace inst={inst} />
      {children}
    </button>
  );
}

export function CardFace({ inst, reveal }: { inst: Instance; reveal?: boolean }) {
  return <CardPicture inst={inst} reveal={reveal} style={NO_CALLOUT} className="pointer-events-none" />;
}

export function CounterPills({ counters }: { counters?: Record<string, number> }) {
  const list = Object.entries(counters ?? {});
  if (!list.length) return null;
  return (
    <span className="pointer-events-none absolute bottom-0.5 left-0.5 flex flex-col items-start gap-0.5">
      {list.map(([k, n]) => (
        <span key={k} className="rounded bg-black/85 px-1 text-[11px] font-semibold text-white tabular-nums">
          {k === "+1/+1" ? `+${n}/+${n}` : k === "-1/-1" ? `-${n}/-${n}` : `${n} ${k}`}
        </span>
      ))}
    </span>
  );
}

/** The lands row: small enough to leave the play area the room, big enough to read the name. */
export const PILE_CARD = 50;

export function DropTile({ name, label, over }: { name: DropName; label: string; over: DropName | null }) {
  return (
    <div data-drop={name} className={`flex items-center justify-center rounded-md border border-dashed px-0.5 text-center text-xs font-semibold leading-tight ${over === name ? "border-accent bg-accent text-accent-ink" : "border-foreground/40 bg-panel-raised"}`}>
      {label}
    </div>
  );
}

export function ZoneChip({
  label,
  count,
  drop,
  ring,
  onClick,
  onPointerDown,
}: {
  label: string;
  count: number;
  drop: DropName;
  ring: string;
  onClick: () => void;
  onPointerDown?: (e: React.PointerEvent) => void;
}) {
  return (
    <button
      type="button"
      data-drop={drop}
      // With a press handler the gesture decides (tap opens, drag moves); otherwise a plain click opens.
      onClick={(e) => {
        if (!onPointerDown || e.detail === 0) onClick();
      }}
      onPointerDown={onPointerDown}
      aria-label={`${label === "Yard" ? "Graveyard" : label}: ${count}`}
      style={onPointerDown ? { touchAction: "none" } : undefined}
      className={`flex min-h-12 min-w-0 flex-1 flex-col items-center justify-center rounded-md border border-foreground/15 bg-panel leading-tight ${ring}`}
    >
      <span className="text-xs text-foreground/80">{label}</span>
      <span className="text-sm font-semibold tabular-nums">{count}</span>
    </button>
  );
}

// ---------- lands ----------

/** The row of land piles under the play area. Sideways swipes scroll it; a tap taps one card. */
export function PileRow({
  label,
  detail,
  game,
  ids,
  scale,
  ring,
  empty,
  dragging,
  onPress,
  update,
  onInspect,
}: {
  label: string;
  detail: string;
  game: GameState;
  ids: string[];
  scale: number;
  ring: string;
  empty: string;
  dragging: string | null;
  onPress: (e: React.PointerEvent, opts: PressOptions) => void;
  update: Update;
  onInspect: (iid: string) => void;
}) {
  const piles = pilesOf(game, ids);
  const width = Math.round(PILE_CARD * scale);
  return (
    <section data-drop="strip" aria-label={`${label}: ${detail}`} className={`felt relative shrink-0 border-t border-foreground/15 ${ring}`}>
      <p className="pointer-events-none flex justify-between px-2 pt-0.5 text-[13px] font-semibold text-foreground/80">
        <span>{label}</span>
        <span className="tabular-nums">{detail}</span>
      </p>
      {/* Room around each card, so a tapped (sideways) one doesn't cover its neighbour. */}
      <div className="flex items-center overflow-x-auto pb-1.5 pt-1" style={{ columnGap: Math.round(width * 0.5), paddingInline: Math.round(width * 0.3), minHeight: Math.round(width * 1.4) + 10, scrollbarWidth: "none" }}>
        {piles.length === 0 && <span className="m-auto text-[13px] text-foreground/70">{empty}</span>}
        {piles.map((pile) => {
          const iid = pile.ids[0];
          const inst = game.cards[iid];
          const name = `${tableName(inst)}, ${pile.ids.length} ${pile.tapped ? "tapped" : "untapped"}`;
          const tap = () => update((g) => toggleTap(g, iid));
          return (
            <Tile
              key={pile.key}
              inst={inst}
              width={width}
              tapped={pile.tapped}
              panX
              faded={dragging === iid && pile.ids.length === 1}
              label={name}
              onTap={tap}
              onHold={() => onInspect(iid)}
              onPress={(e) => onPress(e, { iid, onTap: tap, onHold: () => onInspect(iid) })}
            >
              <CounterPills counters={game.battlefield[iid].counters} />
              {pile.ids.length > 1 && <span className={`pointer-events-none absolute bottom-0 right-0 rounded bg-black/85 px-1.5 text-sm font-bold tabular-nums text-white ${pile.tapped ? "-rotate-90" : ""}`}>×{pile.ids.length}</span>}
            </Tile>
          );
        })}
      </div>
    </section>
  );
}

// ---------- hand ----------

export const HAND_CARD = 72;

/** Each card keeps at least this much showing: about a fingertip. */
export const HAND_MIN_STEP = 50;

export function PhoneHand({
  game,
  scale,
  ring,
  dragging,
  onPress,
  onInspect,
  update,
  landscape,
}: {
  landscape: boolean;
  game: GameState;
  scale: number;
  ring: string;
  dragging: string | null;
  onPress: (e: React.PointerEvent, opts: PressOptions) => void;
  onInspect: (iid: string) => void;
  update: Update;
}) {
  const ids = game.zones.hand;
  const row = useRef<HTMLDivElement>(null);
  const [room, setRoom] = useState(360);
  useEffect(() => {
    const el = row.current;
    if (!el) return;
    const watch = new ResizeObserver(() => setRoom(el.clientWidth));
    watch.observe(el);
    return () => watch.disconnect();
  }, []);
  // Sideways, the hand wraps in the right column: three cards fill a row there.
  const width = landscape ? Math.max(Math.round(HAND_CARD * scale), Math.floor((room - 20) / 3)) : Math.round(HAND_CARD * scale);
  const minStep = Math.round(HAND_MIN_STEP * scale);
  // Cards overlap just enough to fit; past that the row scrolls sideways.
  const step = ids.length > 1 ? Math.min(width + 4, Math.max(minStep, (room - width - 12) / (ids.length - 1))) : width;
  const choosing = game.stage === "bottom";
  // The row only claims sideways swipes when it has something to scroll, so a drag can otherwise go any direction.
  const scrolls = !landscape && width + (ids.length - 1) * minStep > room - 12;
  return (
    <section data-drop="hand" aria-label={`Hand: ${ids.length}`} className={`border-t ${landscape ? "min-h-0 flex-1 overflow-y-auto" : "shrink-0"} border-foreground/10 pb-[env(safe-area-inset-bottom)] ${ring} ${choosing ? "bg-accent/10" : ""}`}>
      <p className="flex justify-between px-2 pt-1 text-[13px] font-semibold text-foreground/80">
        <span>{choosing ? `Tap ${game.toBottom} ${game.toBottom === 1 ? "card" : "cards"} to put on the bottom. Hold to read.` : "Hand"}</span>
        <span className="tabular-nums">{ids.length}</span>
      </p>
      <div ref={row} className={`flex px-1.5 pb-1.5 pt-1 ${landscape ? "flex-wrap gap-1" : "overflow-x-auto"}`} style={{ minHeight: Math.round(width * 1.4) + 10, scrollbarWidth: "none" }}>
        {ids.map((iid, i) => {
          const tap = choosing ? () => update((g) => putOnBottom(g, iid)) : () => onInspect(iid);
          return (
            <Tile
              key={iid}
              inst={game.cards[iid]}
              width={width}
              panX={scrolls}
              faded={dragging === iid}
              label={game.cards[iid].name}
              onTap={tap}
              onHold={() => onInspect(iid)}
              onPress={(e) => onPress(e, { iid, onTap: tap, onHold: () => onInspect(iid) })}
              style={landscape ? undefined : { marginLeft: i === 0 ? 0 : step - width }}
            />
          );
        })}
        {ids.length === 0 && <span className="m-auto text-sm text-foreground/70">No cards in hand. Next turn draws one.</span>}
      </div>
    </section>
  );
}

export type Update = (fn: (g: GameState) => GameState) => void;

export type MoveCard = (iid: string, to: Zone, opts?: Parameters<typeof move>[3]) => void;

export type Tool = "search" | "scry" | "mill" | "tokens";

/** "strip" is the lands row: it means "the battlefield", with no particular spot. */
export type DropName = "battlefield" | "strip" | "hand" | "graveyard" | "exile" | "command" | "library-top" | "library-bottom";
