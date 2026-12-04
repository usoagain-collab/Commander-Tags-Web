"use client";

// The playtest table on phones and touch screens (David, Nov 1, 2026). Same game logic as the desktop table, laid out
// for one thumb: the play area (tokens included) takes the room, with lands always in view as a row of piles
// under it (David, Nov 11, 2026: the old accordion meant tapping back and forth), the side zones are small chips
// that open when needed, and everything but Next turn lives in the menu. Cards move with pointer events rather than
// HTML5 drag, which touch browsers only start after a long press.
import Link from "next/link";
import { useCallback, useEffect, useRef, useState } from "react";
import { tableName } from "./card-picture";
import { inLandRow, move, nextTurn, toggleTap, type GameState, type Zone } from "@/core/playtest/game";
import { MenuSheet, LifeSheet, LibrarySheet, CommandSheet } from "./phone-sheets";
import {
  type PressOptions,
  useCardPress,
  Tile,
  CardFace,
  CounterPills,
  DropTile,
  ZoneChip,
  PileRow,
  PhoneHand,
  type Update,
  type MoveCard,
  type Tool,
  type DropName,
} from "./phone-parts";
import { ArrowLeft } from "@/components/icons/arrow-left";
import { X } from "@/components/icons/x";

const HINT_KEY = "playtest:phone-hint-seen";

// ---------- layout helpers ----------

/** Cards in the play area shrink as it fills, so the board stays in view without scrolling. */
const playWidth = (count: number, scale: number) => Math.round((count <= 9 ? 84 : count <= 16 ? 66 : 52) * scale);
/** Keeps the section's label readable above the first row of cards. */
const LABEL_ROOM = 20;

type Box = { width: number; height: number };

/** The grid a tidy board uses: as many cells as fit this card size. */
function cells(box: Box, width: number) {
  // A little wider than the card: a tapped card turns sideways and shouldn't cover much of its neighbour.
  const cellW = width * 1.15 + 4;
  const cellH = width * 1.4 + 8;
  return { cols: Math.max(1, Math.floor(box.width / cellW)), rows: Math.max(1, Math.floor((box.height - LABEL_ROOM) / cellH)), cellW, cellH };
}

const cellPosition = (i: number, box: Box, width: number) => {
  const { cols, rows, cellW, cellH } = cells(box, width);
  // Once the grid is full, later cards go over the first ones, a little lower, so each still shows.
  const lap = Math.floor(i / (cols * rows));
  const n = i % (cols * rows);
  return {
    x: (((n % cols) * cellW + (cellW - width) / 2) / box.width) * 100,
    y: ((Math.floor(n / cols) * cellH + LABEL_ROOM + lap * 18) / box.height) * 100,
  };
};

/** The first grid cell with no card on it, for a card played without a drop position. */
function freeSpot(game: GameState, box: Box, width: number) {
  const placed = game.zones.battlefield.filter((iid) => !inLandRow(game.cards[iid])).map((iid) => game.battlefield[iid]);
  const { cols, rows, cellW, cellH } = cells(box, width);
  for (let i = 0; i < cols * rows; i++) {
    const spot = cellPosition(i, box, width);
    const taken = placed.some((p) => Math.abs(p.x - spot.x) < ((cellW / 2) / box.width) * 100 && Math.abs(p.y - spot.y) < ((cellH / 2) / box.height) * 100);
    if (!taken) return spot;
  }
  return cellPosition(placed.length, box, width);
}

// ---------- the table ----------

export function PhoneTable({
  game,
  deck,
  update,
  onMove,
  onNewGame,
  onTool,
  onView,
  onInspect,
  freeSpotRef,
  scale,
  landscape,
}: {
  game: GameState;
  deck: { id: string; name: string };
  update: Update;
  onMove: MoveCard;
  onNewGame: () => void;
  onTool: (t: Tool) => void;
  onView: (z: Zone) => void;
  onInspect: (iid: string) => void;
  /** Lets the shared dialogs' Play buttons use this layout's free spots. */
  freeSpotRef: React.RefObject<((g: GameState) => { x: number; y: number }) | null>;
  /** Card size multiplier: 1 on phones, more on tablets. */
  scale: number;
  /** A sideways phone: the field on the left, everything else in a column on the right. */
  landscape: boolean;
}) {
  // How-to strip, until dismissed. Browser storage is fine here: it's only a convenience.
  const [hint, setHint] = useState(false);
  useEffect(() => {
    try {
      setHint(!localStorage.getItem(HINT_KEY));
    } catch {
      setHint(true);
    }
  }, []);
  const dismissHint = () => {
    setHint(false);
    try {
      localStorage.setItem(HINT_KEY, "1");
    } catch {
      // storage blocked: it just comes back next visit
    }
  };
  const [sheet, setSheet] = useState<"menu" | "life" | "library" | "command" | null>(null);
  const area = useRef<HTMLDivElement>(null);
  const playing = game.stage === "playing";

  const ids = game.zones.battlefield;
  // Tokens play in the free area like any other permanent; only lands get their own row.
  const lands = ids.filter((iid) => inLandRow(game.cards[iid]));
  const others = ids.filter((iid) => !inLandRow(game.cards[iid]));
  const size = playWidth(others.length + 1, scale);

  const [box, setBox] = useState<Box>({ width: 360, height: 360 });
  useEffect(() => {
    const el = area.current;
    if (!el) return;
    const read = () => {
      if (el.clientWidth && el.clientHeight) setBox({ width: el.clientWidth, height: el.clientHeight });
    };
    read();
    const watch = new ResizeObserver(read);
    watch.observe(el);
    return () => watch.disconnect();
    // Turning the phone rebuilds the field, so the element to watch changes too.
  }, [landscape]);

  useEffect(() => {
    freeSpotRef.current = (g) => freeSpot(g, box, size);
    return () => {
      freeSpotRef.current = null;
    };
  }, [box, size, freeSpotRef]);

  /** Plays a card at the next free spot (lands ignore it: they go to their section). */
  const play = useCallback((iid: string) => onMove(iid, "battlefield"), [onMove]);

  const onDrop = useCallback(
    (iid: string, target: DropName, ghost: { x: number; y: number }) => {
      if (target === "library-top") return onMove(iid, "library", { library: "top" });
      if (target === "library-bottom") return onMove(iid, "library", { library: "bottom" });
      if (target !== "battlefield" && target !== "strip") return onMove(iid, target);
      const inst = game.cards[iid];
      const el = area.current;
      const onBattlefield = !!game.battlefield[iid];
      if (inLandRow(inst)) {
        if (!onBattlefield) play(iid);
        return;
      }
      if (target === "battlefield" && el) {
        const r = el.getBoundingClientRect();
        return onMove(iid, "battlefield", { at: { x: ((ghost.x - r.left) / r.width) * 100, y: ((ghost.y - r.top) / r.height) * 100 } });
      }
      if (!onBattlefield) play(iid);
    },
    [game, onMove, play],
  );

  const { press, dragging, over, ghost } = useCardPress(onDrop, size);
  const pressCard = (e: React.PointerEvent, opts: PressOptions) => press(e, { canDrag: playing, ...opts });
  const ring = (name: DropName) => (over === name ? "ring-2 ring-inset ring-accent" : "");
  const dragged = dragging ? game.cards[dragging] : null;

  const tidy = useCallback(
    () =>
      update((g) => {
        const list = g.zones.battlefield.filter((iid) => !inLandRow(g.cards[iid]));
        return list.reduce((acc, iid, i) => move(acc, iid, "battlefield", { at: cellPosition(i, box, size) }), g);
      }),
    [box, size, update],
  );

  // When a filling board makes the cards shrink, line them up again: the old spots no longer suit the new size.
  const lastSize = useRef(size);
  useEffect(() => {
    if (size < lastSize.current) tidy();
    lastSize.current = size;
  }, [size, tidy]);

  // Same when the phone turns: the field changes shape. Waits for the new measurements (tidy changes with them).
  const lastLandscape = useRef(landscape);
  const measured = useRef(box);
  useEffect(() => {
    if (measured.current === box) return;
    measured.current = box;
    if (lastLandscape.current !== landscape) {
      lastLandscape.current = landscape;
      tidy();
    }
  }, [box, landscape, tidy]);

  const untappedLands = lands.filter((iid) => !game.battlefield[iid].tapped).length;

  // A downward swipe shouldn't reload the page or bounce it. Restored on leaving.
  useEffect(() => {
    const root = document.documentElement;
    const before = root.style.overscrollBehavior;
    root.style.overscrollBehavior = "none";
    return () => {
      root.style.overscrollBehavior = before;
    };
  }, []);

  const commanders = game.zones.command;
  const firstCommander = commanders[0] ? game.cards[commanders[0]] : null;

  const topBar = (
      <header className="relative flex h-12 shrink-0 items-center gap-1 border-b border-foreground/10 px-1">
        <Link href={`/decks/${deck.id}`} aria-label={`Back to ${deck.name}`} className="btn h-10 shrink-0 gap-1 px-2.5 text-sm font-bold">
          <ArrowLeft size={16} aria-hidden />
          Deck
        </Link>
        <span className="whitespace-nowrap text-sm font-semibold tabular-nums">Turn {game.turn}</span>
        <button type="button" onClick={() => setSheet("life")} aria-label={`Life ${game.life}. Change life`} className="mx-auto flex h-11 min-w-0 items-center justify-center gap-1.5 rounded-md px-2">
          <span aria-hidden className="text-xs opacity-70">
            Life
          </span>
          <span className="display text-2xl leading-none tabular-nums text-accent">{game.life}</span>
        </button>
        <button type="button" onClick={() => setSheet("menu")} className="btn min-h-11 shrink-0">
          Menu
        </button>
      </header>
  );

  const rowProps = { game, scale, ring: ring("strip"), dragging, onPress: pressCard, update, onInspect };
  const field = (
      // Play takes the room (tokens too); lands sit under it as a row, always in view.
      <div className="flex min-h-0 min-w-0 flex-1 flex-col">
        <section data-drop="battlefield" aria-label={`Play: ${others.length}`} style={{ touchAction: "none" }} className={`felt relative min-h-0 flex-1 ${ring("battlefield")}`}>
          <p className="pointer-events-none absolute left-2 top-0.5 z-0 text-[13px] font-semibold text-foreground/80">Play {others.length}</p>
          <div ref={area} className="absolute inset-0 overflow-hidden">
            {others.length === 0 && (
              <p className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center gap-1 px-8 text-center text-sm text-foreground/75">
                Drag a card up from your hand to play it.
              </p>
            )}
            {others.map((iid) => {
              const p = game.battlefield[iid];
              return (
                // A tapped card sticks out sideways by a fifth of its width: keep that inside the field too.
                <div key={iid} className="enter absolute" style={{ left: `max(${p.tapped ? size * 0.2 : 0}px, min(${p.x}%, calc(100% - ${p.tapped ? size * 1.2 : size}px)))`, top: `max(0px, min(${p.y}%, calc(100% - ${Math.round(size * 1.4)}px)))` }}>
                  <Tile
                    inst={game.cards[iid]}
                    width={size}
                    tapped={p.tapped}
                    faded={dragging === iid}
                    label={`${tableName(game.cards[iid])}${p.tapped ? ", tapped" : ""}`}
                    onTap={() => update((g) => toggleTap(g, iid))}
                    onHold={() => onInspect(iid)}
                    onPress={(e) => pressCard(e, { iid, onTap: () => update((g) => toggleTap(g, iid)), onHold: () => onInspect(iid) })}
                  >
                    <CounterPills counters={p.counters} />
                  </Tile>
                </div>
              );
            })}
          </div>
        </section>
        <PileRow label="Lands" detail={lands.length ? `${lands.length} (${untappedLands} untapped)` : "0"} ids={lands} empty="No lands yet. Drag one up from your hand." {...rowProps} />
      </div>
  );

  const zones = (
    <div className="relative shrink-0">
      {hint && (
        <button type="button" onClick={dismissHint} className="flex min-h-11 w-full items-center justify-between gap-2 border-t border-foreground/10 bg-panel px-3 text-left text-[13px] leading-tight">
          <span>Hand: tap to read. Field: tap to tap, hold for moves. Lands stack: taps one.</span>
          <span aria-label="Dismiss" className="shrink-0 text-foreground/70">
            <X size={16} aria-hidden />
          </span>
        </button>
      )}
      {/* While a card is moving, the other zones open up right here, within reach of the thumb, as big targets. */}
      {dragging && (
        <div className={`absolute inset-x-0 z-20 grid gap-1 bg-background p-1 shadow-[0_-8px_24px_rgba(0,0,0,0.5)] ${landscape ? "top-0 h-28 grid-cols-3" : `bottom-0 h-[7rem] ${dragged?.commander ? "grid-cols-5" : "grid-cols-4"}`}`}>
          <DropTile name="graveyard" label="Graveyard" over={over} />
          <DropTile name="exile" label="Exile" over={over} />
          <DropTile name="library-top" label="Library top" over={over} />
          <DropTile name="library-bottom" label="Library bottom" over={over} />
          {dragged?.commander && <DropTile name="command" label="Command" over={over} />}
        </div>
      )}
      {/* Collapsed zones, and the one button that stays out: Next turn. */}
      <div className={`flex items-stretch gap-1 border-t border-foreground/10 p-1 ${landscape ? "flex-wrap" : ""}`}>
        <ZoneChip
          label="Command"
          count={commanders.length}
          drop="command"
          ring={ring("command")}
          onClick={() => setSheet("command")}
          onPointerDown={
            firstCommander && playing
              ? (e) => {
                  pressCard(e, { iid: firstCommander.iid, onTap: () => setSheet("command"), onHold: () => setSheet("command") });
                }
              : undefined
          }
        />
        <ZoneChip label="Library" count={game.zones.library.length} drop="library-top" ring={ring("library-top")} onClick={() => setSheet("library")} />
        <ZoneChip label="Yard" count={game.zones.graveyard.length} drop="graveyard" ring={ring("graveyard")} onClick={() => onView("graveyard")} />
        <ZoneChip label="Exile" count={game.zones.exile.length} drop="exile" ring={ring("exile")} onClick={() => onView("exile")} />
        <button type="button" disabled={!playing} onClick={() => update(nextTurn)} className={`btn btn-accent shrink-0 whitespace-nowrap px-3 text-sm ${landscape ? "min-h-11 w-full" : "min-h-12"}`}>
          Next turn
        </button>
      </div>
    </div>
  );

  const hand = <PhoneHand game={game} scale={scale} ring={ring("hand")} dragging={dragging} onPress={pressCard} onInspect={onInspect} update={update} landscape={landscape} />;

  return (
    <main className={`fixed inset-0 z-[45] flex h-dvh select-none overflow-hidden bg-background ${landscape ? "flex-row" : "flex-col"}`} style={{ touchAction: "manipulation" }}>
      {landscape ? (
        <>
          {field}
          <div className="flex w-[clamp(18rem,36vw,26rem)] shrink-0 flex-col overflow-hidden border-l border-foreground/10">
            {topBar}
            {zones}
            {hand}
          </div>
        </>
      ) : (
        <>
          {topBar}
          {field}
          {zones}
          {hand}
        </>
      )}

      {/* The card under the finger. */}
      {dragged && (
        <div ref={ghost} aria-hidden className="pointer-events-none fixed left-0 top-0 z-50 drop-shadow-2xl" style={{ width: size }}>
          <CardFace inst={dragged} />
        </div>
      )}

      {sheet === "menu" && <MenuSheet game={game} deck={deck} update={update} onTool={onTool} onTidy={tidy} onNewGame={onNewGame} onClose={() => setSheet(null)} />}
      {sheet === "life" && <LifeSheet game={game} update={update} onClose={() => setSheet(null)} />}
      {sheet === "library" && <LibrarySheet game={game} update={update} onTool={onTool} onInspect={onInspect} onClose={() => setSheet(null)} />}
      {sheet === "command" && <CommandSheet game={game} onCast={play} onInspect={onInspect} onClose={() => setSheet(null)} />}
    </main>
  );
}
