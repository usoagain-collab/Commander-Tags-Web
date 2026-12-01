"use client";
// Playtester alpha (David, Dec 1, 2026): you against bots on the rules engine. The engine runs here in the browser;
// bots answer for their seats (src/lib/engine-table/bot.ts) and your priority is passed for you when you can do
// nothing useful (driver.ts). The game survives a refresh: its seed and actions sit in session storage.

import Link from "next/link";
import { useEffect, useMemo, useRef, useState } from "react";
import { chars } from "@/lib/engine/chars";
import { printedFace } from "@/lib/engine/cards";
import { pmapGet } from "@/lib/engine/pmap";
import { decider } from "@/lib/engine/player-control";
import { bugReport, current, openSession, play, type Session } from "@/lib/engine/session";
import { view, viewEvents, type ObjectView } from "@/lib/engine/views";
import { ENGINE_VERSION } from "@/lib/engine/version";
import type { GameSetup } from "@/lib/engine/setup";
import type { Action, Choice, Decision, GameState, ObjectId, Ref, Seat } from "@/lib/engine/types";
import { newMemo, type BotMemo } from "@/lib/engine-table/bot";
import { deckDefs, type GameDeck } from "@/lib/engine-table/defs";
import { advance, canAfford, type PassPrefs } from "@/lib/engine-table/driver";
import { actionLabel, eventLine, nameOf, refName, STEP_NAMES } from "@/lib/engine-table/labels";

const HUMAN: Seat = 0;
type Saved = { key: string; seed: number; actions: { seat: Seat; action: Action }[] };

function setupFor(decks: GameDeck[], seed: number): { setup: GameSetup; errors: string[] } {
  const errors: string[] = [];
  const seats = decks.map((d) => {
    const x = deckDefs(d);
    errors.push(...x.errors);
    return { deck: x.deck, commanders: x.commanders };
  });
  return { setup: { seed, seats, table: { mode: "solo" }, scriptsManifest: `alpha-${ENGINE_VERSION}` }, errors };
}

const memosFor = (n: number, seed: number): Record<Seat, BotMemo> => Object.fromEntries(Array.from({ length: n }, (_, i) => [i, newMemo(seed + i)]));

export function EngineTable({ decks }: { decks: GameDeck[] }) {
  const key = decks.map((d) => d.id).join(",");
  const storageKey = `engine-table:${decks[0].id}`;
  const names = useMemo(() => ["You", ...decks.slice(1).map((d, i) => `Bot ${i + 1} (${d.name})`)], [decks]);
  const images = useMemo(() => {
    const m = new Map<string, string>();
    for (const d of decks)
      for (const { card } of [...d.commanders, ...d.cards]) {
        if (!card.image) continue;
        m.set(card.name, card.image);
        for (const f of card.faces) if (!m.has(f.name)) m.set(f.name, card.image);
      }
    return m;
  }, [decks]);

  const [game, setGame] = useState<{ session: Session; memos: Record<Seat, BotMemo>; log: string[]; errors: string[]; seed: number } | null>(null);
  const [prefs, setPrefs] = useState<PassPrefs>({ stopAlways: false });
  const [message, setMessage] = useState<string | null>(null);
  const [focus, setFocus] = useState<ObjectId | null>(null);
  const [hover, setHover] = useState<ObjectView | null>(null);
  const affordCache = useRef<Map<string, boolean>>(new Map());
  const cacheFor = useRef<unknown>(null);

  const linesOf = (r: ReturnType<typeof advance>["events"]) =>
    r.flatMap(({ events, before, after }) => viewEvents(events, before, after, HUMAN).flatMap((e) => eventLine(e, after, before, names) ?? []));

  // Start (or restore) the game.
  useEffect(() => {
    let saved: Saved | null = null;
    try {
      const raw = sessionStorage.getItem(storageKey);
      if (raw) saved = JSON.parse(raw) as Saved;
    } catch {}
    const seed = saved && saved.key === key ? saved.seed : Math.floor(Math.random() * 1e9);
    const { setup, errors } = setupFor(decks, seed);
    let { session } = openSession(setup);
    if (saved && saved.key === key) for (const a of saved.actions) session = play(session, a.seat, a.action).session;
    const r = advance(session, memosFor(decks.length, seed), HUMAN, { stopAlways: false });
    setGame({ session: r.session, memos: r.memos, log: linesOf(r.events).slice(-300), errors, seed });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key]);

  // Keep the game across a refresh.
  useEffect(() => {
    if (!game) return;
    try {
      sessionStorage.setItem(storageKey, JSON.stringify({ key, seed: game.seed, actions: game.session.history.map(({ seat, action }) => ({ seat, action })) } satisfies Saved));
    } catch {}
  }, [game, key, storageKey]);

  if (!game) return <p className="p-6 text-sm opacity-70">Shuffling up…</p>;

  const s = current(game.session);
  if (cacheFor.current !== s) {
    cacheFor.current = s;
    affordCache.current = new Map();
  }
  const v = view(s, HUMAN);
  const d = s.pendingDecision && decider(s.pendingDecision) === HUMAN ? s.pendingDecision : null;

  const send = (action: Action) => {
    setMessage(null);
    setFocus(null);
    const r = advance(game.session, game.memos, HUMAN, prefs, action);
    if (r.error) return setMessage(r.error);
    setGame({ ...game, session: r.session, memos: r.memos, log: [...game.log, ...linesOf(r.events)].slice(-300) });
  };
  const answer = (choice: Choice) => d && send({ kind: "answer", decision: d.id, choice });

  const undo = () => {
    // Back to just before your last action (bots replay from there).
    const h = game.session.history;
    let i = h.length - 1;
    while (i >= 0 && h[i].seat !== HUMAN) i--;
    while (i >= 0 && h[i].seat === HUMAN && h[i].action.kind === "pass" && i > 0) {
      // skip auto-passes: go back to your last real choice
      i--;
      while (i >= 0 && h[i].seat !== HUMAN) i--;
    }
    if (i < 0) return setMessage("Nothing of yours to undo yet.");
    const r = play(game.session, HUMAN, { kind: "rewind", toAction: i });
    if (r.result.error) return setMessage(r.result.error);
    setGame({ ...game, session: r.session, log: [...game.log, "↶ Undone"] });
  };

  const newGame = () => {
    try {
      sessionStorage.removeItem(storageKey);
    } catch {}
    const seed = Math.floor(Math.random() * 1e9);
    const { setup, errors } = setupFor(decks, seed);
    const r = advance(openSession(setup).session, memosFor(decks.length, seed), HUMAN, prefs);
    setGame({ session: r.session, memos: r.memos, log: linesOf(r.events), errors, seed });
  };

  const saveReport = () => {
    const note = window.prompt("What went wrong? (optional)") ?? "";
    const report = bugReport(game.session.log, s, note);
    const blob = new Blob([JSON.stringify(report)], { type: "application/json" });
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = `deck-genome-bug-${new Date().toISOString().slice(0, 16).replace(/[:T]/g, "-")}.json`;
    a.click();
    URL.revokeObjectURL(a.href);
  };

  // Actions you can take with each object now (priority only).
  const actionsFor = (id: ObjectId) => (d?.kind === "priority" ? d.options.filter((a) => "object" in a && a.object === id) : []);
  const affordable = (a: Action) => {
    const k = JSON.stringify(a);
    let ok = affordCache.current.get(k);
    if (ok === undefined) affordCache.current.set(k, (ok = canAfford(s, HUMAN, a)));
    return ok;
  };
  const selectable = selectableIds(d);

  const tile = (o: ObjectView, small = false) => (
    <CardTile
      key={o.id}
      o={o}
      image={o.name ? images.get(o.name) : undefined}
      small={small}
      glow={actionsFor(o.id).some((a) => a.kind !== "activateMana" && affordable(a)) || selectable.has(o.id)}
      attacking={!!v.combat?.attackers.some((a) => a.id === o.id)}
      onHover={setHover}
      onClick={() => setFocus(focus === o.id ? null : o.id)}
    />
  );

  const battlefieldOf = (seat: Seat) => v.battlefield.filter((o) => o.controller === seat && !o.attachedTo);
  const lands = (os: ObjectView[]) => os.filter((o) => o.typeLine?.includes("Land") && !o.typeLine.includes("Creature"));
  const nonLands = (os: ObjectView[]) => os.filter((o) => !(o.typeLine?.includes("Land") && !o.typeLine.includes("Creature")));
  const me = v.seats[HUMAN];
  const focusObj = focus === null ? null : findView(v, focus);

  return (
    <div className="fixed inset-0 z-[45] flex flex-col gap-2 bg-background p-2 text-sm">
      {/* Top bar */}
      <div className="flex flex-wrap items-center gap-2">
        <Link href={`/decks/${decks[0].id}/table`} className="btn">
          ← Setup
        </Link>
        <span className="rounded-md bg-foreground/10 px-3 py-1.5 font-semibold tabular-nums">
          Turn {v.turn.number} · {v.turn.activeSeat === HUMAN ? "Your" : `${names[v.turn.activeSeat]}'s`} {STEP_NAMES[v.turn.step] ?? v.turn.step}
        </span>
        <span className="rounded border border-gold/50 px-2 py-0.5 text-xs text-gold">Alpha · engine {ENGINE_VERSION}</span>
        <div className="ml-auto flex flex-wrap items-center gap-2">
          <label className="flex items-center gap-1 text-xs opacity-80" title="Off: your priority is passed when you can only pass or tap for mana, and outside your main phases when nothing is on the stack">
            <input type="checkbox" checked={prefs.stopAlways} onChange={(e) => setPrefs({ stopAlways: e.target.checked })} /> Stop at every step
          </label>
          <button type="button" className="btn" onClick={undo} title="Back to before your last choice">
            ↶ Undo
          </button>
          <button type="button" className="btn" onClick={saveReport} title="Download this game as a file that replays exactly, for a bug report">
            ⚑ Bug report
          </button>
          <button type="button" className="btn" onClick={newGame}>
            New game
          </button>
        </div>
      </div>

      <div className="flex min-h-0 flex-1 gap-2">
        {/* The table */}
        <div className="flex min-h-0 flex-1 flex-col gap-2 overflow-y-auto">
          {v.seats
            .filter((x) => x.seat !== HUMAN)
            .map((x) => (
              <section key={x.seat} className={`panel p-2 ${x.lost ? "opacity-40" : ""} ${v.turn.activeSeat === x.seat ? "ring-1 ring-gold/60" : ""}`}>
                <SeatBar seat={x} name={names[x.seat]} command={v.command.filter((o) => o.owner === x.seat)} casts={v.commanderCasts} tile={tile} />
                <div className="mt-1 flex flex-wrap gap-1">{nonLands(battlefieldOf(x.seat)).map((o) => tile(o, true))}</div>
                <div className="mt-1 flex flex-wrap gap-1">{lands(battlefieldOf(x.seat)).map((o) => tile(o, true))}</div>
              </section>
            ))}

          {v.stack.length > 0 && (
            <section className="panel border border-gold/40 p-2">
              <h3 className="eyebrow mb-1">Stack (top first)</h3>
              <div className="flex flex-wrap gap-1">{[...v.stack].reverse().map((o) => tile(o, true))}</div>
            </section>
          )}

          <section className={`panel p-2 ${v.turn.activeSeat === HUMAN ? "ring-1 ring-gold/60" : ""}`}>
            <SeatBar seat={me} name="You" command={v.command.filter((o) => o.owner === HUMAN)} casts={v.commanderCasts} tile={tile} />
            <div className="mt-1 flex min-h-24 flex-wrap gap-1">{nonLands(battlefieldOf(HUMAN)).map((o) => tile(o))}</div>
            <div className="mt-1 flex flex-wrap gap-1">{lands(battlefieldOf(HUMAN)).map((o) => tile(o, true))}</div>
          </section>

          <ZoneLists v={v} names={names} tile={tile} />
        </div>

        {/* Side: preview, the object's actions, the log */}
        <aside className="hidden w-72 shrink-0 flex-col gap-2 md:flex">
          <div className="panel flex min-h-0 flex-col p-2">
            {(focusObj ?? hover) ? <ObjectDetail o={(focusObj ?? hover)!} image={images.get((focusObj ?? hover)!.name ?? "")} /> : <p className="opacity-60">Hover a card to see it. Click one for its actions.</p>}
          </div>
          <div className="panel min-h-0 flex-1 overflow-y-auto p-2 text-xs leading-relaxed">
            <h3 className="eyebrow mb-1">Log</h3>
            {game.errors.map((e) => (
              <p key={e} className="text-amber-300">
                {e}
              </p>
            ))}
            {[...game.log].reverse().map((l, i) => (
              <p key={i} className={l.startsWith("—") ? "mt-1 font-semibold" : ""}>
                {l}
              </p>
            ))}
          </div>
        </aside>
      </div>

      {/* Your hand stays in view */}
      <section className="panel shrink-0 p-2">
        <h3 className="eyebrow mb-1">Your hand ({me.hand.length})</h3>
        <div className="flex gap-1 overflow-x-auto pb-1">{me.hand.map((o) => tile(o, true))}</div>
      </section>

      {/* Focused card's actions (also on phones, where the side column is hidden) */}
      {focusObj && actionsFor(focusObj.id).length > 0 && (
        <div className="panel flex flex-wrap items-center gap-2 p-2">
          <span className="font-semibold">{focusObj.name}:</span>
          {actionsFor(focusObj.id).map((a, i) => (
            <button key={i} type="button" className={`btn ${affordable(a) ? "btn-gold" : "opacity-60"}`} onClick={() => send(a)}>
              {actionLabel(s, a)}
              {!affordable(a) && " (can't pay now)"}
            </button>
          ))}
          <button type="button" className="btn" onClick={() => setFocus(null)}>
            Close
          </button>
        </div>
      )}

      {/* What you're being asked */}
      <div className="panel border border-gold/50 p-2">
        {message && <p className="mb-1 text-red-400">{message}</p>}
        {v.over ? (
          <div className="flex items-center gap-3">
            <strong className="text-gold">{v.winner === null ? "Game over: a draw." : v.winner === HUMAN ? "You won!" : `${names[v.winner]} won.`}</strong>
            <button type="button" className="btn btn-gold" onClick={newGame}>
              New game
            </button>
          </div>
        ) : d ? (
          <DecisionPanel
            key={d.id}
            d={d}
            s={s}
            names={names}
            send={send}
            answer={answer}
            affordable={affordable}
            onEndTurn={
              d.kind === "priority" && s.turn.activeSeat === HUMAN && !s.zones.stack.length
                ? () => {
                    const r = (() => {
                      const r0 = advance(game.session, game.memos, HUMAN, prefs, { kind: "pass" });
                      let r1 = r0;
                      const ev = [...r0.events];
                      for (let i = 0; i < 400 && !r1.error; i++) {
                        const st = current(r1.session);
                        const pd = st.pendingDecision;
                        if (st.turn.number !== s.turn.number || !pd || pd.kind !== "priority" || decider(pd) !== HUMAN || st.zones.stack.length) break;
                        r1 = advance(r1.session, r1.memos, HUMAN, prefs, { kind: "pass" });
                        ev.push(...r1.events);
                      }
                      return { ...r1, events: ev };
                    })();
                    if (r.error) setMessage(r.error);
                    setGame({ ...game, session: r.session, memos: r.memos, log: [...game.log, ...linesOf(r.events)].slice(-300) });
                  }
                : undefined
            }
          />
        ) : (
          <p className="opacity-70">Waiting for the bots…</p>
        )}
      </div>
    </div>
  );
}

function findView(v: ReturnType<typeof view>, id: ObjectId): ObjectView | null {
  const all = [...v.battlefield, ...v.stack, ...v.exile, ...v.command, ...v.seats.flatMap((x) => [...x.hand, ...x.graveyard, ...x.knownLibrary])];
  return all.find((o) => o.id === id) ?? null;
}

function selectableIds(d: Decision | null): Set<ObjectId> {
  if (!d) return new Set();
  const ids = [...(d.candidates ?? []), ...(d.refs ?? []).flatMap((r) => ("o" in r ? [r.o] : [])), ...(d.blockOptions ?? []).map((b) => b.blocker)];
  return new Set(ids);
}

function CardTile({ o, image, small, glow, attacking, onHover, onClick }: { o: ObjectView; image?: string; small?: boolean; glow: boolean; attacking: boolean; onHover: (o: ObjectView | null) => void; onClick: () => void }) {
  const w = small ? "w-[4.5rem]" : "w-24";
  const counters = Object.entries(o.counters).filter(([, n]) => n);
  return (
    <button
      type="button"
      onMouseEnter={() => onHover(o)}
      onMouseLeave={() => onHover(null)}
      onClick={onClick}
      className={`relative ${w} shrink-0 rounded-md text-left transition-transform ${o.tapped ? "rotate-12 opacity-75" : ""} ${glow ? "ring-2 ring-gold" : ""} ${attacking ? "-translate-y-2 ring-2 ring-red-400" : ""}`}
      title={o.name ?? "Face-down card"}
    >
      {image && !o.faceDown ? (
        <img src={image} alt={o.name ?? ""} className="aspect-[5/7] w-full rounded-md object-cover" draggable={false} />
      ) : (
        <div className="flex aspect-[5/7] w-full flex-col justify-between rounded-md border border-line bg-panel-raised p-1 text-[10px] leading-tight">
          <span className="font-semibold">{o.name ?? "Face down"}</span>
          <span className="opacity-70">{o.token ? "Token · " : ""}{o.typeLine}</span>
        </div>
      )}
      {(o.power != null || counters.length > 0 || o.damage > 0) && (
        <span className="absolute bottom-1 left-1 right-1 flex flex-wrap justify-end gap-0.5 text-[10px]">
          {counters.map(([k, n]) => (
            <span key={k} className="rounded bg-black/80 px-1 text-white">
              {n} {k}
            </span>
          ))}
          {o.damage > 0 && <span className="rounded bg-red-700 px-1 text-white">−{o.damage}</span>}
          {o.power != null && (
            <span className="rounded bg-black/85 px-1 font-bold text-white">
              {o.power}/{o.toughness}
            </span>
          )}
        </span>
      )}
      {o.commander && <span className="absolute left-1 top-1 rounded bg-black/80 px-1 text-[10px] text-gold">♛</span>}
      {o.summoningSick && o.zone === "battlefield" && o.typeLine?.includes("Creature") && <span className="absolute right-1 top-1 rounded bg-black/80 px-1 text-[10px] text-white">zz</span>}
    </button>
  );
}

function SeatBar({ seat, name, command, casts, tile }: { seat: ReturnType<typeof view>["seats"][number]; name: string; command: ObjectView[]; casts: ReturnType<typeof view>["commanderCasts"]; tile: (o: ObjectView, small?: boolean) => React.ReactNode }) {
  const tax = casts.filter((c) => c.owner === seat.seat && c.casts > 0);
  const pool = Object.entries(seat.pool).filter(([, n]) => typeof n === "number" && n > 0);
  return (
    <div className="flex flex-wrap items-center gap-3">
      <strong>{name}</strong>
      <span className="display text-2xl text-gold tabular-nums">{seat.life}</span>
      {seat.poison > 0 && <span className="text-green-300">☠ {seat.poison}</span>}
      <span className="opacity-70">Hand {seat.handCount}</span>
      <span className="opacity-70">Library {seat.libraryCount}</span>
      <span className="opacity-70">Graveyard {seat.graveyard.length}</span>
      {pool.length > 0 && <span className="rounded bg-foreground/10 px-1">Pool: {pool.map(([k, n]) => `${n}${k}`).join(" ")}</span>}
      {seat.commanderDamage.filter((c) => c.total > 0).map((c) => (
        <span key={c.commander} className="text-red-300">
          {c.total} from {c.commander}
        </span>
      ))}
      {tax.map((t) => (
        <span key={t.commander} className="opacity-70">
          {t.commander} tax {2 * t.casts}
        </span>
      ))}
      {seat.lost && <span className="text-red-400">Out: {seat.lossReason}</span>}
      {command.length > 0 && <div className="ml-auto flex gap-1">{command.map((o) => tile(o, true))}</div>}
    </div>
  );
}

function ZoneLists({ v, names, tile }: { v: ReturnType<typeof view>; names: string[]; tile: (o: ObjectView, small?: boolean) => React.ReactNode }) {
  const zones = [...v.seats.map((x) => ({ label: `${names[x.seat]}'s graveyard`, cards: x.graveyard })), { label: "Exile", cards: v.exile }].filter((z) => z.cards.length);
  if (!zones.length) return null;
  return (
    <section className="panel p-2">
      {zones.map((z) => (
        <details key={z.label} className="mb-1">
          <summary className="cursor-pointer">
            {z.label} ({z.cards.length})
          </summary>
          <div className="mt-1 flex flex-wrap gap-1">{z.cards.map((o) => tile(o, true))}</div>
        </details>
      ))}
    </section>
  );
}

function ObjectDetail({ o, image }: { o: ObjectView; image?: string }) {
  return (
    <div className="flex min-h-0 flex-col gap-1 overflow-y-auto">
      {image && !o.faceDown && (
        <img src={image} alt={o.name ?? ""} className="w-full rounded-lg" />
      )}
      <strong>{o.name ?? "Face-down card"}</strong>
      {o.typeLine && <span className="opacity-70">{o.typeLine}</span>}
      {o.text && <p className="whitespace-pre-line text-xs">{o.text}</p>}
      {o.manual && <p className="text-xs text-amber-300">By hand: {o.manual}</p>}
    </div>
  );
}

// ---------------------------------------------------------------- decisions

type PanelProps = { d: Decision; s: GameState; names: string[]; send: (a: Action) => void; answer: (c: Choice) => void; affordable: (a: Action) => boolean; onEndTurn?: () => void };

function DecisionPanel(p: PanelProps) {
  const { d, s, answer } = p;
  return (
    <div className="flex flex-col gap-2">
      <p className="font-semibold">{d.kind === "priority" ? priorityPrompt(s) : d.prompt}</p>
      <DecisionBody {...p} />
      <div className="flex flex-wrap gap-2 text-xs">
        {d.kind !== "priority" && d.default && (
          <button type="button" className="btn" onClick={() => answer(d.default!)}>
            Use the suggested answer
          </button>
        )}
        <RawAnswer d={d} answer={answer} />
      </div>
    </div>
  );
}

function priorityPrompt(s: GameState): string {
  const top = s.zones.stack[s.zones.stack.length - 1];
  if (top !== undefined) return `${nameOf(s, top)} is on the stack. Respond, or pass to let it resolve.`;
  return s.turn.activeSeat === HUMAN ? "Your move: play a land, cast a spell (click a glowing card), or pass." : "You have priority.";
}

function Btn({ children, onClick, gold, on }: { children: React.ReactNode; onClick: () => void; gold?: boolean; on?: boolean }) {
  return (
    <button type="button" className={`btn ${gold || on ? "btn-gold" : ""}`} aria-pressed={on} onClick={onClick}>
      {children}
    </button>
  );
}

function objName(s: GameState, id: ObjectId) {
  const o = pmapGet(s.objects, id);
  return o ? nameOf(s, id) : `#${id}`;
}

function DecisionBody({ d, s, names, send, answer, affordable, onEndTurn }: PanelProps) {
  const [sel, setSel] = useState<ObjectId[]>([]);
  const [refs, setRefs] = useState<Ref[]>([]);
  const [num, setNum] = useState<number>(() => (d.default && "number" in d.default ? d.default.number : (d.min ?? 0)));
  const [amounts, setAmounts] = useState<number[]>(() => (d.default && "amounts" in d.default ? d.default.amounts : (d.refs ?? []).map(() => 0)));
  const [modes, setModes] = useState<number[]>([]);
  const [text, setText] = useState<string>(() => (d.default && "creatureType" in d.default ? d.default.creatureType : d.default && "cardName" in d.default ? d.default.cardName : ""));
  const [order, setOrder] = useState<number[]>(() => (d.triggers ?? []).map((t) => t.id));
  const [arr, setArr] = useState<Record<number, "top" | "bottom">>({});
  const [atk, setAtk] = useState<Record<number, number>>({}); // attacker -> index into refs
  const [blk, setBlk] = useState<Record<number, number | null>>({});
  const toggle = (id: ObjectId) => setSel((x) => (x.includes(id) ? x.filter((y) => y !== id) : [...x, id]));
  const refKey = (r: Ref) => ("p" in r ? `p${r.p}` : `o${r.o}`);
  const toggleRef = (r: Ref) => setRefs((x) => (x.some((y) => refKey(y) === refKey(r)) ? x.filter((y) => refKey(y) !== refKey(r)) : [...x, r]));
  const min = d.min ?? 0;
  const max = d.max ?? 99;

  switch (d.kind) {
    case "priority": {
      const useful = d.options.filter((a) => a.kind !== "pass" && a.kind !== "activateMana").sort((a, b) => Number(affordable(b)) - Number(affordable(a)));
      return (
        <div className="flex flex-wrap items-center gap-2">
          <Btn gold onClick={() => send({ kind: "pass" })}>
            {s.zones.stack.length ? "Pass (let it resolve)" : "Pass"}
          </Btn>
          {onEndTurn && <Btn onClick={onEndTurn}>End turn</Btn>}
          {useful.length > 0 && (
            <select className="rounded-md border border-line bg-panel-raised px-2 py-2" value="" onChange={(e) => e.target.value !== "" && send(useful[Number(e.target.value)])}>
              <option value="">All actions ({useful.length})…</option>
              {useful.map((a, i) => (
                <option key={i} value={i}>
                  {actionLabel(s, a)}
                  {affordable(a) ? "" : " (can't pay now)"}
                </option>
              ))}
            </select>
          )}
        </div>
      );
    }
    case "mulligan":
      return (
        <div className="flex gap-2">
          <Btn gold onClick={() => answer({ yes: false })}>
            Keep
          </Btn>
          <Btn onClick={() => answer({ yes: true })}>Mulligan</Btn>
        </div>
      );
    case "payCost": {
      const taps = d.options.filter((a) => a.kind === "activateMana");
      return (
        <div className="flex flex-wrap gap-2">
          <Btn gold onClick={() => answer({ pay: "auto" })}>
            Auto pay
          </Btn>
          <Btn onClick={() => answer({ pay: "pool" })}>Pay from my pool</Btn>
          <Btn onClick={() => answer({ cancel: true })}>Cancel</Btn>
          {taps.map((a, i) => (
            <Btn key={i} onClick={() => send(a)}>
              {actionLabel(s, a)}
            </Btn>
          ))}
        </div>
      );
    }
    case "payOrNot":
      return (
        <div className="flex gap-2">
          <Btn gold onClick={() => answer({ pay: "auto" })}>
            Pay
          </Btn>
          <Btn onClick={() => answer({ pay: "decline" })}>Don&apos;t pay</Btn>
        </div>
      );
    case "yesNo":
    case "commanderToCommandZone":
      return (
        <div className="flex flex-wrap gap-2">
          <Btn gold onClick={() => answer({ yes: true })}>
            Yes
          </Btn>
          <Btn onClick={() => answer({ yes: false })}>No</Btn>
          {d.kind === "commanderToCommandZone" && <Btn onClick={() => answer({ yes: true, always: true })}>Yes, always</Btn>}
        </div>
      );
    case "chooseTargets": {
      const all = d.refs ?? [];
      return (
        <div className="flex flex-wrap items-center gap-2">
          {all.map((r) => (
            <Btn key={refKey(r)} on={refs.some((y) => refKey(y) === refKey(r))} onClick={() => toggleRef(r)}>
              {refName(s, r, names)}
            </Btn>
          ))}
          <Btn gold onClick={() => answer({ targets: refs })}>
            Confirm ({refs.length}
            {d.max !== undefined ? ` of ${d.min === d.max ? d.max : `${min}-${max}`}` : ""})
          </Btn>
        </div>
      );
    }
    case "divide":
    case "assignCombatDamage":
      return (
        <div className="flex flex-wrap items-center gap-2">
          {(d.refs ?? []).map((r, i) => (
            <label key={refKey(r)} className="flex items-center gap-1">
              {refName(s, r, names)}
              <input type="number" min={0} className="w-16 rounded border border-line bg-panel-raised px-1 py-1" value={amounts[i] ?? 0} onChange={(e) => setAmounts((x) => x.map((y, j) => (j === i ? Number(e.target.value) : y)))} />
            </label>
          ))}
          <span className="opacity-70">
            {amounts.reduce((a, b) => a + b, 0)} of {d.total}
          </span>
          <Btn gold onClick={() => answer({ amounts })}>
            Confirm
          </Btn>
        </div>
      );
    case "chooseObjects":
    case "bottomCards":
    case "legendRule":
      return (
        <div className="flex flex-wrap items-center gap-2">
          {(d.candidates ?? []).map((id) => (
            <Btn key={id} on={sel.includes(id)} onClick={() => toggle(id)}>
              {d.ordered && sel.includes(id) ? `${sel.indexOf(id) + 1}. ` : ""}
              {objName(s, id)}
            </Btn>
          ))}
          <Btn gold onClick={() => answer({ objects: sel })}>
            Confirm ({sel.length}
            {d.min === d.max ? ` of ${min}` : ` · ${min}-${max}`})
          </Btn>
        </div>
      );
    case "chooseModes": {
      const n = d.counterChoices?.length ?? modeCount(s, d);
      return (
        <div className="flex flex-wrap items-center gap-2">
          {Array.from({ length: n }, (_, i) => (
            <Btn key={i} on={modes.includes(i)} onClick={() => setModes((x) => (x.includes(i) ? x.filter((y) => y !== i) : [...x, i]))}>
              {d.counterChoices ? `${d.counterChoices[i].kind} on ${objName(s, d.counterChoices[i].object)}` : `Mode ${i + 1}`}
            </Btn>
          ))}
          <Btn gold onClick={() => answer({ modes })}>
            Confirm
          </Btn>
          {d.source !== undefined && <span className="w-full whitespace-pre-line text-xs opacity-70">{textOf(s, d.source)}</span>}
        </div>
      );
    }
    case "chooseX":
    case "chooseNumber":
      return (
        <div className="flex items-center gap-2">
          <input type="number" min={min} max={max} className="w-20 rounded border border-line bg-panel-raised px-1 py-1" value={num} onChange={(e) => setNum(Number(e.target.value))} />
          <Btn gold onClick={() => answer({ number: num })}>
            Confirm
          </Btn>
        </div>
      );
    case "chooseColor":
      return (
        <div className="flex gap-2">
          {(["W", "U", "B", "R", "G", "C"] as const).map((c) => (
            <Btn key={c} onClick={() => answer({ color: c })}>
              {c}
            </Btn>
          ))}
        </div>
      );
    case "chooseCreatureType":
    case "chooseCardName":
      return (
        <div className="flex items-center gap-2">
          <input className="rounded border border-line bg-panel-raised px-2 py-1" value={text} onChange={(e) => setText(e.target.value)} />
          <Btn gold onClick={() => answer(d.kind === "chooseCreatureType" ? { creatureType: text } : { cardName: text })}>
            Confirm
          </Btn>
        </div>
      );
    case "chooseOpponent": {
      const seats = d.refs?.length ? d.refs.flatMap((r) => ("p" in r ? [r.p] : [])) : s.seatOrder.filter((x) => x !== HUMAN && !s.seats[x].lost);
      return (
        <div className="flex flex-wrap gap-2">
          {seats.map((x) => (
            <Btn key={x} onClick={() => answer({ player: x })}>
              {names[x]}
            </Btn>
          ))}
        </div>
      );
    }
    case "orderTriggers":
      return (
        <div className="flex flex-col gap-1">
          <span className="text-xs opacity-70">The first goes on the stack first, so it resolves last.</span>
          {order.map((id, i) => {
            const t = d.triggers!.find((x) => x.id === id)!;
            return (
              <div key={id} className="flex items-center gap-2">
                <span>
                  {i + 1}. {t.name}
                </span>
                <Btn onClick={() => setOrder((x) => swap(x, i, i - 1))}>↑</Btn>
                <Btn onClick={() => setOrder((x) => swap(x, i, i + 1))}>↓</Btn>
              </div>
            );
          })}
          <div>
            <Btn gold onClick={() => answer({ order })}>
              Confirm
            </Btn>
          </div>
        </div>
      );
    case "orderReplacements":
      return (
        <div className="flex flex-wrap gap-2">
          {(d.replacements ?? []).map((r, i) => (
            <Btn key={i} onClick={() => answer({ replacement: i })}>
              {r.name}
            </Btn>
          ))}
        </div>
      );
    case "arrange": {
      const ids = d.candidates ?? [];
      const bottomWord = d.purpose === "surveil" ? "Graveyard" : "Bottom";
      return (
        <div className="flex flex-wrap items-center gap-2">
          {ids.map((id) => (
            <span key={id} className="flex items-center gap-1">
              {objName(s, id)}
              <Btn on={(arr[id] ?? "top") === "top"} onClick={() => setArr((x) => ({ ...x, [id]: "top" }))}>
                Top
              </Btn>
              <Btn on={arr[id] === "bottom"} onClick={() => setArr((x) => ({ ...x, [id]: "bottom" }))}>
                {bottomWord}
              </Btn>
            </span>
          ))}
          <Btn gold onClick={() => answer({ top: ids.filter((id) => (arr[id] ?? "top") === "top"), bottom: ids.filter((id) => arr[id] === "bottom") })}>
            Confirm
          </Btn>
        </div>
      );
    }
    case "declareAttackers": {
      const targets = d.refs ?? [];
      return (
        <div className="flex flex-col gap-1">
          {(d.candidates ?? []).map((id) => (
            <div key={id} className="flex flex-wrap items-center gap-2">
              <Btn on={atk[id] !== undefined} onClick={() => setAtk((x) => (x[id] !== undefined ? omit(x, id) : { ...x, [id]: 0 }))}>
                {objName(s, id)}
              </Btn>
              {atk[id] !== undefined && targets.length > 1 && (
                <select className="rounded border border-line bg-panel-raised px-1 py-1" value={atk[id]} onChange={(e) => setAtk((x) => ({ ...x, [id]: Number(e.target.value) }))}>
                  {targets.map((r, i) => (
                    <option key={refKey(r)} value={i}>
                      → {refName(s, r, names)}
                    </option>
                  ))}
                </select>
              )}
            </div>
          ))}
          <div className="flex gap-2">
            <Btn gold onClick={() => answer({ attacks: Object.entries(atk).map(([a, t]) => ({ attacker: Number(a), target: targets[t] })) })}>
              {Object.keys(atk).length ? `Attack with ${Object.keys(atk).length}` : "No attack"}
            </Btn>
            <Btn onClick={() => setAtk(Object.fromEntries((d.candidates ?? []).map((id) => [id, 0])))}>All</Btn>
          </div>
        </div>
      );
    }
    case "declareBlockers":
      return (
        <div className="flex flex-col gap-1">
          {(d.blockOptions ?? []).map((row) => (
            <label key={row.blocker} className="flex flex-wrap items-center gap-2">
              {objName(s, row.blocker)}
              <select className="rounded border border-line bg-panel-raised px-1 py-1" value={blk[row.blocker] ?? ""} onChange={(e) => setBlk((x) => ({ ...x, [row.blocker]: e.target.value === "" ? null : Number(e.target.value) }))}>
                <option value="">Don&apos;t block</option>
                {row.attackers.map((a) => (
                  <option key={a} value={a}>
                    Block {objName(s, a)}
                  </option>
                ))}
              </select>
            </label>
          ))}
          <div>
            <Btn gold onClick={() => answer({ blocks: Object.entries(blk).flatMap(([b, a]) => (a === null || a === undefined ? [] : [{ blocker: Number(b), attacker: a }])) })}>
              Confirm blocks
            </Btn>
          </div>
        </div>
      );
    case "splitPiles": {
      const ids = d.candidates ?? [];
      return (
        <div className="flex flex-wrap items-center gap-2">
          {ids.map((id) => (
            <Btn key={id} on={sel.includes(id)} onClick={() => toggle(id)}>
              {objName(s, id)} {sel.includes(id) ? "(pile 2)" : "(pile 1)"}
            </Btn>
          ))}
          <Btn gold onClick={() => answer({ piles: [ids.filter((x) => !sel.includes(x)), sel] })}>
            Confirm
          </Btn>
        </div>
      );
    }
    case "choosePile":
      return (
        <div className="flex gap-2">
          <Btn onClick={() => answer({ pile: 0 })}>Pile 1</Btn>
          <Btn onClick={() => answer({ pile: 1 })}>Pile 2</Btn>
        </div>
      );
    case "manualResolve":
      return (
        <div className="flex flex-col gap-2">
          {d.source !== undefined && <p className="whitespace-pre-line text-xs">{textOf(s, d.source)}</p>}
          <p className="text-xs text-amber-300">This card has no script yet. Hand tools aren&apos;t on this screen yet: use Undo if it matters, or mark it done.</p>
          <div>
            <Btn gold onClick={() => answer({ done: true })}>
              Done
            </Btn>
          </div>
        </div>
      );
    default:
      return null;
  }
}

function swap<T>(xs: T[], i: number, j: number): T[] {
  if (j < 0 || j >= xs.length) return xs;
  const out = xs.slice();
  [out[i], out[j]] = [out[j], out[i]];
  return out;
}

function omit<T>(x: Record<number, T>, k: number): Record<number, T> {
  const out = { ...x };
  delete out[k];
  return out;
}

function textOf(s: GameState, id: ObjectId): string {
  const o = pmapGet(s.objects, id);
  if (!o) return "";
  const src = o.ability ? pmapGet(s.objects, o.ability.source) : o;
  return src ? printedFace(src).oracleText : "";
}

/** How many modes the source's script offers (the engine's question doesn't list them). */
function modeCount(s: GameState, d: Decision): number {
  const fallback = Math.max(d.max ?? 1, 3);
  if (d.source === undefined) return fallback;
  const o = pmapGet(s.objects, d.source);
  const src = o?.ability ? pmapGet(s.objects, o.ability.source) : o;
  const find = (x: unknown): number | null => {
    if (Array.isArray(x)) {
      for (const y of x) {
        const r = find(y);
        if (r) return r;
      }
      return null;
    }
    if (x && typeof x === "object") {
      const r = x as Record<string, unknown>;
      if (Array.isArray(r.modes)) return r.modes.length;
      if (r.modes && typeof r.modes === "object" && Array.isArray((r.modes as Record<string, unknown>).options)) return ((r.modes as Record<string, unknown>).options as unknown[]).length;
      for (const v of Object.values(r)) {
        const n = find(v);
        if (n) return n;
      }
    }
    return null;
  };
  try {
    return find(src?.def.script) ?? find(src && chars(s, src.id).abilities.map((a) => a.ability)) ?? fallback;
  } catch {
    return fallback;
  }
}

/** Last resort for any question the screen doesn't draw well: type the answer as JSON. */
function RawAnswer({ d, answer }: { d: Decision; answer: (c: Choice) => void }) {
  const [open, setOpen] = useState(false);
  const [text, setText] = useState(() => JSON.stringify(d.default ?? {}));
  const ref = useRef<HTMLTextAreaElement>(null);
  if (d.kind === "priority") return null;
  if (!open)
    return (
      <button type="button" className="underline opacity-60" onClick={() => setOpen(true)}>
        Answer by hand (JSON)
      </button>
    );
  return (
    <span className="flex w-full items-start gap-2">
      <textarea ref={ref} className="h-16 flex-1 rounded border border-line bg-panel-raised p-1 font-mono text-xs" value={text} onChange={(e) => setText(e.target.value)} />
      <button
        type="button"
        className="btn"
        onClick={() => {
          try {
            answer(JSON.parse(text) as Choice);
          } catch {
            ref.current?.focus();
          }
        }}
      >
        Send
      </button>
    </span>
  );
}
