"use client";

// The playtest table (Phase 6a): solo goldfish on any screen. All game logic lives in src/core/playtest/game.ts; this
// file draws the wide-screen table and the shared dialogs, and turns drags, clicks and keys into those functions.
// Narrow, short or touch screens get the layout in phone-table.tsx. The game is kept in session storage, so a refresh
// doesn't lose it (this tab only; nothing goes to the database).
import { useRoom } from "@/lib/playtest/use-room";
import { Multiplayer } from "./multiplayer";
import Link from "next/link";
import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from "react";
import { browserApi } from "@/api/browser";
import { type DeckToken } from "@/lib/deck/tokens";
import { PhoneTable } from "./phone-table";
import { CardSheet } from "./phone-sheets";
import {
  flipCard,
  toggleFaceDown,
  addCounter,
  zoneOf,
  deckKey,
  draw,
  move,
  newGame,
  nextTurn,
  putOnBottom,
  readSaved,
  shuffleLibrary,
  toggleTap,
  untapAll,
  type DeckCard,
  type GameState,
  type Instance,
  type Zone,
} from "@/core/playtest/game";
import { TopBar, CardMenu, ShortcutSheet } from "./table-menus";
import { ZoneViewer, LibrarySearch, ScryDialog, MillDialog, TokenPicker } from "./table-dialogs";
import { MulliganDialog } from "./mulligan-dialog";
import { CommandZone, LibraryZone, PileZone, Battlefield, HoverPreview, Hand } from "./table-zones";

const storageKey = (deckId: string) => `playtest:${deckId}`;

type Props = {
  deck: { id: string; name: string };
  cards: DeckCard[];
  tokens: DeckToken[];
  canFlag: boolean;
  /** Your name at a shared table (v2 multiplayer). */
  playerName?: string | null;
};

/** Reads a CSS media query, live. */
function useMedia(query: string) {
  return useSyncExternalStore(
    (changed) => {
      const list = window.matchMedia(query);
      list.addEventListener("change", changed);
      return () => list.removeEventListener("change", changed);
    },
    () => window.matchMedia(query).matches,
    () => false,
  );
}

export function PlaytestTable({ deck, cards, tokens, canFlag, playerName }: Props) {
  const key = deckKey(cards);
  // A narrow window, a sideways phone, or any touch screen: mouse-style dragging doesn't suit these.
  const compact = useMedia("(max-width: 767px), (max-height: 520px), (pointer: coarse)");
  const tablet = useMedia("(min-width: 700px) and (min-height: 600px)");
  const sideways = useMedia("(max-height: 520px) and (orientation: landscape)");
  // The card seen big in the phone layout's card sheet.
  const [inspect, setInspect] = useState<string | null>(null);
  const freeSpot = useRef<((g: GameState) => { x: number; y: number }) | null>(null);
  const [game, setGame] = useState<GameState | null>(null);
  const [preview, setPreview] = useState<Instance | null>(null);
  const [viewing, setViewing] = useState<Zone | null>(null);
  // 6b: right-click menu on a battlefield card, and the library tool being used.
  const [menu, setMenu] = useState<{ iid: string; x: number; y: number } | null>(null);
  const [tool, setTool] = useState<"search" | "scry" | "mill" | "tokens" | null>(null);
  const [help, setHelp] = useState(false);
  const [toast, setToast] = useState<string | null>(null);
  const say = useCallback((msg: string) => {
    setToast(msg);
    window.setTimeout(() => setToast((t) => (t === msg ? null : t)), 3000);
  }, []);

  /** Flags a card as an underperformer for this deck (6d): saved to the deck, shown as a badge in the editor. */
  const flag = useCallback(
    async (inst: Instance) => {
      if (inst.token) return say("Tokens can't be flagged.");
      if (!canFlag) return say("Only the deck's owner can flag cards.");
      const { data, error } = await browserApi().decks.flag(deck.id, inst.oracleId);
      say(error ? `Couldn't flag: ${error.message}` : `Flagged ${inst.name} as an underperformer (${data}×). It shows in the editor.`);
    },
    [canFlag, deck.id, say],
  );

  // Restore this tab's game for the same deck list, or deal a new one.
  useEffect(() => {
    let saved: GameState | null = null;
    try {
      saved = readSaved(sessionStorage.getItem(storageKey(deck.id)), key);
    } catch {
      // storage blocked: just play without saving
    }
    setGame(saved ?? newGame(cards, Date.now() >>> 0));
    // Only on first load; New game deals again.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    if (!game) return;
    try {
      sessionStorage.setItem(storageKey(deck.id), JSON.stringify({ deckKey: key, state: game }));
    } catch {
      // storage full or blocked: the game still works, it just won't survive a refresh
    }
  }, [game, deck.id, key]);

  const update = useCallback((fn: (g: GameState) => GameState) => setGame((g) => (g ? fn(g) : g)), []);
  const clearPreview = useCallback(() => setPreview(null), []);
  // Multiplayer (v2): a shared table by room code; each player runs their own game.
  const room = useRoom(game, { name: playerName || "Player", deck: deck.name });
  const restart = () => setGame((g) => newGame(cards, Date.now() >>> 0, g?.freeMulligan ?? true, g?.pinned));

  // Keys for the common actions (6d adds the rest and a help sheet).
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const el = e.target as HTMLElement;
      if (el.tagName === "INPUT" || el.tagName === "TEXTAREA" || e.ctrlKey || e.metaKey || e.altKey) return;
      const k = e.key.toLowerCase();
      if (k === "escape") {
        setViewing(null);
        setMenu(null);
        setTool(null);
        setHelp(false);
        setInspect(null);
      }
      if (e.key === "?") {
        setHelp((h) => !h);
        e.preventDefault();
        return;
      }
      if (!game || game.stage !== "playing" || tool) return;
      // Keys that act on the card under the mouse (any zone it's visible in).
      const hovered = preview && game.cards[preview.iid] ? preview : null;
      const onField = hovered && game.battlefield[hovered.iid] ? hovered.iid : null;
      if ((e.key === "+" || e.key === "=") && onField) update((g) => addCounter(g, onField, "+1/+1", 1));
      else if (e.key === "-" && onField) update((g) => addCounter(g, onField, "+1/+1", -1));
      else if (k === "t" && onField) update((g) => toggleTap(g, onField));
      else if (k === "x" && hovered) {
        if (!hovered.back) return say(`${hovered.name} has no back face to flip to.`);
        update((g) => flipCard(g, hovered.iid));
      } else if (k === "z" && hovered) update((g) => toggleFaceDown(g, hovered.iid));
      else if (k === "f" && hovered) void flag(hovered);
      else if (k === "g" && hovered) update((g) => move(g, hovered.iid, "graveyard"));
      else if (k === "e" && hovered) update((g) => move(g, hovered.iid, "exile"));
      else if (k === "h" && hovered) update((g) => move(g, hovered.iid, "hand"));
      else if (k === "b" && hovered && !onField) update((g) => move(g, hovered.iid, "battlefield"));
      // Table actions.
      else if (k === "n") update(nextTurn);
      else if (k === "u") update(untapAll);
      else if (k === "d") update((g) => draw(g));
      else if (k === "s") update(shuffleLibrary);
      else if (k === "l") setTool("search");
      else if (k === "y") setTool("scry");
      else if (k === "m") setTool("mill");
      else if (k === "k") setTool("tokens");
      else return;
      e.preventDefault();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [game, update, preview, tool, flag, say]);

  if (cards.length === 0)
    return (
      <p className="p-6 text-sm">
        This deck has no cards to play yet.{" "}
        <Link href={`/decks/${deck.id}`} className="underline">
          Back to the deck
        </Link>
      </p>
    );
  if (!game) return <p className="p-6 text-sm opacity-70">Shuffling…</p>;
  const card = (iid: string) => game.cards[iid];
  // A card played without a drop position takes the phone layout's next free spot when that layout is showing.
  const drop = (iid: string, to: Zone, opts?: Parameters<typeof move>[3]) =>
    update((g) => move(g, iid, to, to === "battlefield" && !opts?.at && freeSpot.current ? { ...opts, at: freeSpot.current(g) } : opts));
  const onInspect = compact ? setInspect : undefined;

  return (
    <>
      {compact ? (
        <PhoneTable game={game} deck={deck} update={update} onMove={drop} onNewGame={restart} onTool={setTool} onView={setViewing} onInspect={setInspect} freeSpotRef={freeSpot} scale={tablet ? 1.5 : 1} landscape={sideways} />
      ) : (
      <main className="fixed inset-0 z-[45] flex flex-col gap-2 bg-background p-2">
        <TopBar game={game} deck={deck} update={update} onNewGame={restart} onTool={setTool} onHelp={() => setHelp(true)} />
        <div className="flex min-h-0 flex-1 gap-2">
          {/* Side zones: scrolls on short screens rather than spilling into the hand. */}
          <aside className="w-[11.5rem] shrink-0 overflow-y-auto">
            <div className="grid grid-cols-2 gap-2">
              <CommandZone game={game} onDrop={(iid) => drop(iid, "command")} onPreview={setPreview} />
              <LibraryZone game={game} onDraw={() => update((g) => draw(g))} onDrop={(iid, where) => drop(iid, "library", { library: where })} />
              <PileZone title="Yard" zone="graveyard" game={game} onDrop={(iid) => drop(iid, "graveyard")} onOpen={() => setViewing("graveyard")} onPreview={setPreview} />
              <PileZone title="Exile" zone="exile" game={game} onDrop={(iid) => drop(iid, "exile")} onOpen={() => setViewing("exile")} onPreview={setPreview} />
            </div>
          </aside>
          <Battlefield
            game={game}
            onDrop={(iid, at) => drop(iid, "battlefield", { at })}
            onTap={(iid) => update((g) => toggleTap(g, iid))}
            onPreview={setPreview}
            onMenu={(iid, x, y) => setMenu({ iid, x, y })}
          />
        </div>
        <Hand game={game} onDrop={(iid) => drop(iid, "hand")} onPreview={setPreview} onBottom={(iid) => update((g) => putOnBottom(g, iid))} onPlay={(iid) => drop(iid, "battlefield")} />
      </main>
      )}

      {!compact && <HoverPreview card={preview ? (game.cards[preview.iid] ?? null) : null} onLeave={clearPreview} />}
      {game.stage === "mulligan" && <MulliganDialog game={game} update={update} card={card} onInspect={onInspect} />}
      {viewing && <ZoneViewer zone={viewing} game={game} onClose={() => setViewing(null)} onMove={drop} onPreview={setPreview} onInspect={onInspect} />}
      {inspect && compact && <CardSheet game={game} iid={inspect} update={update} onMove={drop} onFlag={flag} canFlag={canFlag} onClose={() => setInspect(null)} />}
      {menu && zoneOf(game, menu.iid) === "battlefield" && (
        <CardMenu game={game} at={menu} update={update} onMove={drop} onFlag={flag} onClose={() => setMenu(null)} />
      )}
      {tool === "search" && <LibrarySearch game={game} update={update} onMove={drop} onPreview={setPreview} onInspect={onInspect} onClose={() => setTool(null)} />}
      {tool === "scry" && <ScryDialog compact={compact} game={game} update={update} onClose={() => setTool(null)} />}
      {tool === "mill" && <MillDialog compact={compact} game={game} update={update} onClose={() => setTool(null)} />}
      {tool === "tokens" && <TokenPicker compact={compact} tokens={tokens} update={update} place={(g) => freeSpot.current?.(g)} onClose={() => setTool(null)} />}
      {help && <ShortcutSheet onClose={() => setHelp(false)} />}
      <Multiplayer room={room} compact={compact} />
      {toast && (
        <div role="status" className={`fixed left-1/2 z-[70] w-max max-w-[calc(100vw-2rem)] -translate-x-1/2 rounded-lg bg-accent px-4 py-2 text-sm text-accent-ink shadow-lg ${compact ? "top-14" : "bottom-6"}`}>
          {toast}
        </div>
      )}
    </>
  );
}
