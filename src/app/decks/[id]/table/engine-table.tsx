"use client";
// Playtester alpha (David, Dec 1, 2026): you against bots on the rules engine. The engine runs here in the browser;
// bots answer for their seats (src/core/engine-table/bot.ts) and your priority is passed for you when you can do
// nothing useful (driver.ts). The game survives a refresh: its seed and actions sit in session storage.
// Look (Dec 1, 2026, after David found the first screen bare): a lamp-lit card table, opponents across the top,
// the stack in the middle, your mat and a fanned hand at the bottom. Cards on the table answer questions too.

import Link from "next/link";
import { useEffect, useMemo, useRef, useState } from "react";
import { decider } from "@/lib/engine/player-control";
import { bugReport, current, openSession, play, type Session } from "@/lib/engine/session";
import { view, viewEvents, type ObjectView } from "@/lib/engine/views";
import { ENGINE_VERSION } from "@/lib/engine/version";
import type { GameSetup } from "@/lib/engine/setup";
import type { Action, Choice, Decision, ObjectId, Seat } from "@/lib/engine/types";
import { newMemo, type BotMemo } from "@/core/engine-table/bot";
import { deckDefs, type GameDeck } from "@/core/engine-table/defs";
import { advance, canAfford, type PassPrefs } from "@/core/engine-table/driver";
import { actionLabel, eventLine, STEP_NAMES } from "@/core/engine-table/labels";
import { DecisionPanel } from "./decisions";
import { CardFace, FloatingPreview, Medallion, PhaseTrack, Piles, TableCard, ZonePile, ZoneSheet, type CardSize, type CardState } from "./table-parts";
import css from "./table.module.css";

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
  const [showLog, setShowLog] = useState(false);
  const [sheet, setSheet] = useState<{ title: string; cards: ObjectView[] } | null>(null);
  const [picked, setPicked] = useState<ObjectId[]>([]);
  const pickRef = useRef<((id: ObjectId) => void) | null>(null);
  const narrow = useNarrow();
  const colors = useMemo(
    () => decks.map((dk) => [...new Set(dk.commanders.flatMap(({ card }) => card.faces.flatMap((f) => f.colors ?? [])))].filter((c) => "WUBRG".includes(c))),
    [decks],
  );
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

  const endTurn = () => {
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
    setFocus(null);
    if (r1.error) setMessage(r1.error);
    setGame({ ...game, session: r1.session, memos: r1.memos, log: [...game.log, ...linesOf(ev)].slice(-300) });
  };

  // Actions you can take with each object now (priority only).
  const actionsFor = (id: ObjectId) => (d?.kind === "priority" ? d.options.filter((a) => "object" in a && a.object === id && a.kind !== "activateMana") : []);
  const affordable = (a: Action) => {
    const k = JSON.stringify(a);
    let ok = affordCache.current.get(k);
    if (ok === undefined) affordCache.current.set(k, (ok = canAfford(s, HUMAN, a)));
    return ok;
  };
  const selectable = selectableIds(d);
  const pickedSet = new Set(d && d.kind !== "priority" ? picked : []);
  const attackers = new Set(v.combat?.attackers.map((a) => a.id) ?? []);
  const blockers = new Set(v.combat?.blockers.map((b) => b.id) ?? []);

  const stateOf = (o: ObjectView): CardState => ({
    playable: actionsFor(o.id).some(affordable) || (selectable.has(o.id) && !pickedSet.has(o.id)),
    picked: pickedSet.has(o.id),
    attacking: attackers.has(o.id),
    blocking: blockers.has(o.id),
  });

  const clickCard = (o: ObjectView) => {
    if (d && d.kind !== "priority" && selectable.has(o.id) && pickRef.current) return pickRef.current(o.id);
    const acts = actionsFor(o.id).filter(affordable);
    // A land in your hand plays with one tap; anything else opens its card first.
    if (acts.length === 1 && acts[0].kind === "playLand" && actionsFor(o.id).length === 1) return send(acts[0]);
    setFocus(focus === o.id ? null : o.id);
  };

  const card = (o: ObjectView, size: CardSize, label?: string) => (
    <TableCard key={o.id} o={o} image={o.name ? images.get(o.name) : undefined} size={size} state={stateOf(o)} onHover={setHover} onClick={() => clickCard(o)} label={label} />
  );
  const pileCard = (o: ObjectView, n: number, size: CardSize) => card(o, size, n > 1 ? `×${n}` : undefined);

  const isLand = (o: ObjectView) => !!o.typeLine?.includes("Land") && !o.typeLine.includes("Creature");
  const boardOf = (seat: Seat) => v.battlefield.filter((o) => o.controller === seat && o.attachedTo === null);
  const me = v.seats[HUMAN];
  const focusObj = focus === null ? null : findView(v, focus);
  const opponents = v.seats.filter((x) => x.seat !== HUMAN);
  const lastLine = [...game.log].reverse().find((l) => !l.startsWith("—"));
  const myTurn = v.turn.activeSeat === HUMAN;
  const stackTop = v.stack[v.stack.length - 1];

  const zones = (x: (typeof v.seats)[number]) => (
    <>
      <ZonePile label="Library" count={x.libraryCount} />
      <ZonePile
        label="Yard"
        count={x.graveyard.length}
        top={x.graveyard[x.graveyard.length - 1]}
        image={images.get(x.graveyard[x.graveyard.length - 1]?.name ?? "")}
        onOpen={x.graveyard.length ? () => setSheet({ title: `${names[x.seat]}: graveyard`, cards: x.graveyard }) : undefined}
      />
    </>
  );

  return (
    <div className={`${css.room} fixed inset-0 z-[45] flex flex-col gap-2 overflow-hidden p-2 text-sm text-white sm:p-3`}>
      {/* Top bar */}
      <header className={`${css.glass} relative flex flex-wrap items-center gap-x-3 gap-y-1 rounded-xl px-2 py-1.5`}>
        <Link href={`/decks/${decks[0].id}/table`} className="rounded-md px-2 py-1 text-white/75 hover:bg-white/10 hover:text-white">
          ← Setup
        </Link>
        <span className="font-display text-base tabular-nums">
          Turn {v.turn.number} <span className="text-white/50">·</span> <span className={myTurn ? "text-gold" : ""}>{myTurn ? "Your turn" : `${shortName(names[v.turn.activeSeat])}'s turn`}</span>
        </span>
        <div className="hidden sm:block">
          <PhaseTrack step={v.turn.step} mine={myTurn} />
        </div>
        <span className="sm:hidden text-xs text-white/70">{STEP_NAMES[v.turn.step] ?? v.turn.step}</span>
        {lastLine && <span className="hidden min-w-0 flex-1 truncate text-xs text-white/55 lg:block">{lastLine}</span>}
        <div className="ml-auto flex flex-wrap items-center gap-1">
          <label className="flex items-center gap-1 rounded-md px-2 py-1 text-xs text-white/70" title="Off: your priority is passed when you can only pass or tap for mana, and outside your main phases when nothing is on the stack">
            <input type="checkbox" checked={prefs.stopAlways} onChange={(e) => setPrefs({ stopAlways: e.target.checked })} /> <span className="max-sm:hidden">Stop every step</span><span className="sm:hidden">Stop all</span>
          </label>
          <TopBtn onClick={undo} title="Back to before your last choice">↶ Undo</TopBtn>
          <TopBtn onClick={() => setShowLog((x) => !x)} on={showLog} title="What happened so far">☰ Log</TopBtn>
          <TopBtn onClick={saveReport} title="Download this game as a file that replays exactly, for a bug report">⚑ Bug</TopBtn>
          <TopBtn onClick={newGame} title="Shuffle up a new game">New game</TopBtn>
          <span className="hidden rounded-full border border-gold/40 px-2 py-0.5 text-[10px] text-gold/90 sm:inline">Alpha · {ENGINE_VERSION}</span>
        </div>
      </header>

      <div className="flex min-h-0 flex-1 gap-2">
        <div className="flex min-h-0 min-w-0 flex-1 flex-col gap-2 overflow-y-auto overflow-x-hidden pr-0.5 md:overflow-y-hidden">
          {/* Opponents across the table */}
          <div className="grid shrink-0 gap-2 md:max-h-[46%] md:shrink md:overflow-y-auto" style={{ gridTemplateColumns: `repeat(auto-fit, minmax(min(100%, 18rem), 1fr))` }}>
            {opponents.map((x) => {
              const board = boardOf(x.seat);
              const cmd = v.command.filter((o) => o.owner === x.seat);
              const choosing = v.decision && "choosing" in v.decision && v.decision.seat === x.seat;
              return (
                <section key={x.seat} className={`${css.mat} ${v.turn.activeSeat === x.seat ? css.matActive : ""} flex min-w-0 flex-col gap-2 rounded-2xl p-2 ${x.lost ? "opacity-40" : ""}`}>
                  <div className="flex items-center gap-2">
                    <Medallion life={x.life} poison={x.poison} colors={colors[x.seat] ?? []} active={v.turn.activeSeat === x.seat} lost={x.lost} />
                    <div className="min-w-0 flex-1">
                      <p className="truncate font-semibold">{names[x.seat]}</p>
                      <p className="flex flex-wrap gap-x-2 text-xs text-white/60">
                        <span title="Cards in hand">✋ {x.handCount}</span>
                        <SeatNotes seat={x} casts={v.commanderCasts} />
                        {choosing && <span className="text-gold">thinking…</span>}
                        {x.lost && <span className="text-red-300">Out: {x.lossReason}</span>}
                      </p>
                    </div>
                    {cmd.map((o) => card(o, "xs"))}
                    {zones(x)}
                  </div>
                  <Row>{board.filter((o) => !isLand(o)).map((o, _, all) => card(o, narrow || all.length > 10 ? "xs" : "sm"))}</Row>
                  <Row>
                    <Piles cards={board.filter(isLand)} size="xs" render={pileCard} />
                  </Row>
                </section>
              );
            })}
          </div>

          {/* The middle of the table: the stack, or what is going on */}
          <div className="flex shrink-0 justify-center">
            {v.stack.length > 0 ? (
              <div className={`${css.glass} flex max-w-full items-end gap-3 overflow-x-auto rounded-2xl px-3 py-2`}>
                <span className="eyebrow self-center text-gold">On the stack</span>
                <div className="flex items-end">
                  {v.stack.map((o, i) => (
                    <div key={o.id} className={i === v.stack.length - 1 ? css.stackTop : "-mr-8 opacity-70"} style={{ zIndex: i }}>
                      {card(o, i === v.stack.length - 1 ? "md" : "sm")}
                    </div>
                  ))}
                </div>
                {stackTop && <span className="max-w-48 self-center text-xs text-white/70">{stackTop.abilityOf !== undefined ? "Ability: " : ""}{stackTop.name} resolves next{stackTop.controller !== HUMAN ? ` (${shortName(names[stackTop.controller])})` : ""}</span>}
              </div>
            ) : v.combat && v.combat.attackers.length > 0 ? (
              <div className="rounded-full bg-red-950/70 px-4 py-1 text-xs text-red-100">
                ⚔ {v.combat.attackers.length} attacking{v.combat.blockers.length ? ` · ${v.combat.blockers.length} blocking` : ""}
              </div>
            ) : (
              <div className="h-1" />
            )}
          </div>

          {/* Your mat */}
          <section className={`${css.mat} ${myTurn ? css.matActive : ""} flex min-h-[13rem] flex-1 gap-3 rounded-2xl p-2 sm:p-3 md:min-h-0 md:overflow-y-auto`}>
            <div className="flex shrink-0 flex-col items-center gap-1.5">
              <Medallion big life={me.life} poison={me.poison} colors={colors[HUMAN] ?? []} active={myTurn} lost={me.lost} />
              <span className="text-xs font-semibold">You</span>
              <SeatNotes seat={me} casts={v.commanderCasts} column />
            </div>
            <div className="flex min-w-0 flex-1 flex-col justify-between gap-2">
              <Row big>{boardOf(HUMAN).filter((o) => !isLand(o)).map((o, _, all) => card(o, narrow || all.length > 12 ? "sm" : "md"))}</Row>
              <Row>
                <Piles cards={boardOf(HUMAN).filter(isLand)} size="sm" render={pileCard} />
              </Row>
            </div>
            <div className="grid shrink-0 grid-cols-2 content-start gap-x-2 gap-y-1.5">
              {zones(me)}
              <ZonePile label="Exile" count={v.exile.length} top={v.exile[v.exile.length - 1]} image={images.get(v.exile[v.exile.length - 1]?.name ?? "")} onOpen={v.exile.length ? () => setSheet({ title: "Exile", cards: v.exile }) : undefined} />
              {v.command.filter((o) => o.owner === HUMAN).map((o) => (
                <div key={o.id} className="flex flex-col items-center gap-0.5">
                  {card(o, "xs")}
                  <span className="text-[9px] uppercase tracking-wide text-white/55">Command</span>
                </div>
              ))}
            </div>
          </section>
        </div>

        {showLog && (
          <aside className={`${css.glass} flex w-72 shrink-0 flex-col rounded-xl p-2 text-xs leading-relaxed max-md:fixed max-md:inset-x-2 max-md:bottom-2 max-md:top-14 max-md:z-50 max-md:w-auto`}>
            <div className="mb-1 flex items-center justify-between">
              <h3 className="eyebrow text-gold">Log</h3>
              <button type="button" className="text-white/60 hover:text-white" onClick={() => setShowLog(false)} aria-label="Close log">
                ✕
              </button>
            </div>
            <div className="min-h-0 flex-1 overflow-y-auto">
              {game.errors.map((e) => (
                <p key={e} className="text-amber-300">
                  {e}
                </p>
              ))}
              {[...game.log].reverse().map((l, i) => (
                <p key={i} className={l.startsWith("—") ? "mt-1.5 font-semibold text-gold/90" : "text-white/80"}>
                  {l}
                </p>
              ))}
            </div>
          </aside>
        )}
      </div>

      {/* Bottom: the question, your hand, the big button */}
      <div className="flex shrink-0 flex-wrap items-end gap-2 md:flex-nowrap">
        <div data-decision className={`${css.glass} order-1 max-h-[38vh] min-w-[13rem] flex-1 basis-0 overflow-y-auto rounded-xl p-3 md:order-none md:max-w-[26rem] md:basis-auto`}>
          {message && <p className="mb-1 text-red-300">{message}</p>}
          {v.over ? (
            <p className="font-display text-base text-gold">{v.winner === null ? "Game over: a draw." : v.winner === HUMAN ? "You won!" : `${shortName(names[v.winner])} won.`}</p>
          ) : d ? (
            <DecisionPanel key={d.id} d={d} s={s} names={names} send={send} answer={answer} affordable={affordable} pickRef={pickRef} onPicked={setPicked} />
          ) : (
            <p className="text-white/70">Waiting for the bots…</p>
          )}
          {d && d.kind !== "priority" && selectable.size > 0 && <p className="mt-1 text-xs text-sky-200/80">Tip: tap the glowing cards on the table to pick them.</p>}
        </div>

        <Hand cards={me.hand} render={(o) => (
          <TableCard o={o} image={o.name ? images.get(o.name) : undefined} size="md" state={stateOf(o)} onHover={setHover} onClick={() => clickCard(o)} />
        )} focus={focus} />

        <div className="order-2 flex shrink-0 flex-col items-center gap-2 md:order-none md:ml-auto">
          {v.over ? (
            <BigBtn onClick={newGame}>New game</BigBtn>
          ) : d?.kind === "priority" ? (
            <>
              {myTurn && !s.zones.stack.length && (
                <button type="button" className="rounded-full border border-white/25 px-3 py-1 text-xs text-white/80 hover:bg-white/10" onClick={endTurn}>
                  End turn ⏭
                </button>
              )}
              <BigBtn onClick={() => send({ kind: "pass" })}>{s.zones.stack.length ? "Resolve" : myTurn && (v.turn.step === "main1" || v.turn.step === "main2") ? "Next" : "Pass"}</BigBtn>
            </>
          ) : null}
        </div>
      </div>

      {/* A card you tapped: big, with what you can do with it */}
      {focusObj && (
        <div className="fixed inset-0 z-[52] flex items-end justify-center p-3 pb-44 md:items-center md:pb-3">
          <button type="button" aria-label="Close card" className="absolute inset-0 cursor-default bg-black/40" onClick={() => setFocus(null)} />
          <div role="dialog" aria-label={focusObj.name ?? "Card"} className={`${css.glass} relative flex w-full max-w-md gap-3 rounded-2xl p-3`}>
            <div className="w-36 shrink-0">
              <CardFace o={focusObj} image={images.get(focusObj.name ?? "")} size="lg" />
            </div>
            <div className="flex min-w-0 flex-1 flex-col gap-2">
              <p className="font-display text-lg leading-tight">{focusObj.name ?? "Face-down card"}</p>
              {focusObj.typeLine && <p className="text-xs text-white/60">{focusObj.typeLine}</p>}
              {focusObj.text && <p className="max-h-32 overflow-y-auto whitespace-pre-line text-xs text-white/85">{focusObj.text}</p>}
              {focusObj.manual && <p className="text-xs text-amber-300">By hand: {focusObj.manual}</p>}
              <div className="mt-auto flex flex-wrap gap-2">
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
            </div>
          </div>
        </div>
      )}

      {sheet && <ZoneSheet title={sheet.title} cards={sheet.cards} render={(o) => card(o, "md")} onClose={() => setSheet(null)} />}
      {!focusObj && <FloatingPreview o={hover} image={hover?.name ? images.get(hover.name) : undefined} />}

      {v.over && (
        <div className="pointer-events-none fixed inset-x-0 top-1/3 z-[50] flex justify-center">
          <div className={`${css.glass} ${css.enter} rounded-2xl px-8 py-5 text-center`}>
            <p className="font-display text-3xl text-gold">{v.winner === HUMAN ? "Victory" : v.winner === null ? "Draw" : "Defeat"}</p>
            <p className="mt-1 text-sm text-white/70">{v.winner === null ? "Nobody won this one." : v.winner === HUMAN ? "Every bot is out." : `${shortName(names[v.winner])} took the table.`}</p>
          </div>
        </div>
      )}
    </div>
  );
}

/** Phones and small windows get smaller cards on the table. */
function useNarrow(): boolean {
  const [narrow, setNarrow] = useState(false);
  useEffect(() => {
    const m = window.matchMedia("(max-width: 767px)");
    const on = () => setNarrow(m.matches);
    on();
    m.addEventListener("change", on);
    return () => m.removeEventListener("change", on);
  }, []);
  return narrow;
}

const shortName = (n: string) => n.replace(/ \(.*\)$/, "");

function TopBtn({ children, onClick, title, on }: { children: React.ReactNode; onClick: () => void; title: string; on?: boolean }) {
  return (
    <button type="button" title={title} aria-pressed={on} onClick={onClick} className={`rounded-md px-2 py-1 text-xs ${on ? "bg-gold text-gold-ink" : "text-white/75 hover:bg-white/10 hover:text-white"}`}>
      {children}
    </button>
  );
}

function BigBtn({ children, onClick }: { children: React.ReactNode; onClick: () => void }) {
  return (
    <button
      type="button"
      onClick={onClick}
      className="grid size-20 place-items-center rounded-full border-2 border-gold-hover bg-[radial-gradient(circle_at_35%_30%,#f4cb74,#e8b54d_45%,#a87822)] font-display text-base font-semibold text-gold-ink shadow-[0_6px_24px_rgba(232,181,77,0.35)] transition-transform hover:scale-105 active:scale-95"
    >
      {children}
    </button>
  );
}

function Row({ children, big }: { children: React.ReactNode; big?: boolean }) {
  return <div className={`flex flex-wrap items-end gap-1.5 ${big ? "min-h-[7.5rem] content-start" : "empty:hidden"}`}>{children}</div>;
}

/** Your hand, fanned like you're holding it. Scrolls sideways when it gets big. */
function Hand({ cards, render, focus }: { cards: ObjectView[]; render: (o: ObjectView) => React.ReactNode; focus: ObjectId | null }) {
  const n = cards.length;
  const spread = Math.min(4, 24 / Math.max(n, 1));
  return (
    <div className="order-3 flex min-w-0 flex-[2] basis-full justify-center overflow-x-auto overflow-y-visible px-4 pb-3 pt-7 md:order-none md:basis-auto" aria-label={`Your hand, ${n} cards`}>
      {n === 0 && <p className="self-center text-xs text-white/40">No cards in hand</p>}
      {cards.map((o, i) => {
        const mid = (n - 1) / 2;
        return (
          <div
            key={o.id}
            className={`${css.handCard} ${focus === o.id ? css.handCardOn : ""} relative ${i ? "-ml-6 sm:-ml-4" : ""}`}
            style={{ "--fan": `${(i - mid) * spread}deg`, "--drop": `${Math.abs(i - mid) * Math.abs(i - mid) * 0.6}px`, zIndex: i } as React.CSSProperties}
          >
            {render(o)}
          </div>
        );
      })}
    </div>
  );
}

function SeatNotes({ seat, casts, column }: { seat: ReturnType<typeof view>["seats"][number]; casts: ReturnType<typeof view>["commanderCasts"]; column?: boolean }) {
  const tax = casts.filter((c) => c.owner === seat.seat && c.casts > 0);
  const pool = Object.entries(seat.pool).filter(([, n]) => typeof n === "number" && n > 0);
  const notes = [
    ...(pool.length ? [<span key="pool" className="rounded bg-white/10 px-1 text-white/85">Pool {pool.map(([k, n]) => `${n}${k}`).join(" ")}</span>] : []),
    ...seat.commanderDamage.filter((c) => c.total > 0).map((c) => (
      <span key={`d${c.commander}`} className="text-red-300" title={`Commander damage from ${c.commander}`}>
        ♛ {c.total} {column ? "" : `from ${c.commander}`}
      </span>
    )),
    ...tax.map((t) => (
      <span key={`t${t.commander}`} title={`${t.commander}: commander tax`}>
        Tax +{2 * t.casts}
      </span>
    )),
  ];
  if (!notes.length) return null;
  return column ? <div className="flex max-w-20 flex-col items-center gap-0.5 text-center text-[10px] text-white/60">{notes}</div> : <>{notes}</>;
}

function findView(v: ReturnType<typeof view>, id: ObjectId): ObjectView | null {
  const all = [...v.battlefield, ...v.stack, ...v.exile, ...v.command, ...v.seats.flatMap((x) => [...x.hand, ...x.graveyard, ...x.knownLibrary])];
  return all.find((o) => o.id === id) ?? null;
}

function selectableIds(d: Decision | null): Set<ObjectId> {
  if (!d || d.kind === "priority") return new Set();
  const ids = [...(d.candidates ?? []), ...(d.refs ?? []).flatMap((r) => ("o" in r ? [r.o] : [])), ...(d.blockOptions ?? []).map((b) => b.blocker)];
  return new Set(ids);
}
