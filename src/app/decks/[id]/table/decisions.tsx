"use client";
// The question you're being asked on the bot table: one body per decision kind, plus a JSON box as a last resort.

import { useEffect, useRef, useState } from "react";
import { chars } from "@/lib/engine/chars";
import { printedFace } from "@/lib/engine/cards";
import { pmapGet } from "@/lib/engine/pmap";
import type { Action, Choice, Decision, GameState, ObjectId, Ref } from "@/lib/engine/types";
import { actionLabel, nameOf, refName } from "@/core/engine-table/labels";

const HUMAN = 0;
export type PanelProps = { d: Decision; s: GameState; names: string[]; send: (a: Action) => void; answer: (c: Choice) => void; affordable: (a: Action) => boolean;
  /** Cards tapped on the table while this question is open come here (targets, attackers, blockers, cards to pick). */
  pickRef?: { current: ((id: ObjectId) => void) | null };
  /** What is picked so far, so the table can mark those cards. */
  onPicked?: (ids: ObjectId[]) => void;
};

export function DecisionPanel(p: PanelProps) {
  const { d, s, answer } = p;
  return (
    <div className="flex flex-col gap-2">
      <p className="font-display text-base leading-snug">{d.kind === "priority" ? priorityPrompt(s) : d.prompt}</p>
      <DecisionBody {...p} />
      <div className="flex flex-wrap gap-3 text-xs empty:hidden">
        {d.kind !== "priority" && d.default && (
          <button type="button" className="underline opacity-75 hover:opacity-100" onClick={() => answer(d.default!)}>
            Use the suggested answer
          </button>
        )}
        <RawAnswer d={d} answer={answer} />
      </div>
    </div>
  );
}

export function priorityPrompt(s: GameState): string {
  const top = s.zones.stack[s.zones.stack.length - 1];
  if (top !== undefined) return `${nameOf(s, top)} is on the stack. Respond, or pass to let it resolve.`;
  return s.turn.activeSeat === HUMAN ? "Your move. Glowing cards can be played: tap one, or pass." : "You have priority.";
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

function DecisionBody({ d, s, names, send, answer, affordable, pickRef, onPicked }: PanelProps) {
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

  // Tapping a card on the table answers the same way as its button here.
  useEffect(() => {
    if (!pickRef) return;
    pickRef.current = (id: ObjectId) => {
      switch (d.kind) {
        case "chooseTargets":
          if ((d.refs ?? []).some((r) => "o" in r && r.o === id)) toggleRef({ o: id });
          return;
        case "chooseObjects":
        case "bottomCards":
        case "legendRule":
        case "splitPiles":
          if ((d.candidates ?? []).includes(id)) toggle(id);
          return;
        case "declareAttackers":
          if ((d.candidates ?? []).includes(id)) setAtk((x) => (x[id] !== undefined ? omit(x, id) : { ...x, [id]: 0 }));
          return;
        case "declareBlockers": {
          // Each tap moves the blocker to the next attacker it can block, then back to not blocking.
          const row = (d.blockOptions ?? []).find((b) => b.blocker === id);
          if (!row) return;
          setBlk((x) => {
            const at = x[id] == null ? -1 : row.attackers.indexOf(x[id]!);
            const next = row.attackers[at + 1];
            return { ...x, [id]: next === undefined ? null : next };
          });
          return;
        }
      }
    };
    return () => {
      pickRef.current = null;
    };
  });
  const pickedIds = [...sel, ...refs.flatMap((r) => ("o" in r ? [r.o] : [])), ...Object.keys(atk).map(Number), ...Object.entries(blk).flatMap(([b, a]) => (a == null ? [] : [Number(b)]))];
  const pickedKey = pickedIds.join(",");
  useEffect(() => {
    onPicked?.(pickedKey ? pickedKey.split(",").map(Number) : []);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pickedKey]);

  switch (d.kind) {
    case "priority": {
      // Pass and End turn are the big buttons beside this panel; here, every other action as a list.
      const useful = d.options.filter((a) => a.kind !== "pass" && a.kind !== "activateMana").sort((a, b) => Number(affordable(b)) - Number(affordable(a)));
      if (!useful.length) return null;
      return (
        <div className="flex flex-wrap items-center gap-2">
          <select className="rounded-md border border-line bg-panel-raised px-2 py-2" value="" onChange={(e) => e.target.value !== "" && send(useful[Number(e.target.value)])}>
            <option value="">All actions ({useful.length})…</option>
            {useful.map((a, i) => (
              <option key={i} value={i}>
                {actionLabel(s, a)}
                {affordable(a) ? "" : " (can't pay now)"}
              </option>
            ))}
          </select>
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

export function textOf(s: GameState, id: ObjectId): string {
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
