"use client";

// Small helpers for the decision panel (split from decisions.tsx, refactor M5a).
import { useRef, useState } from "react";
import { chars } from "@/lib/engine/chars";
import { printedFace } from "@/lib/engine/cards";
import { pmapGet } from "@/lib/engine/pmap";
import type { Choice, Decision, GameState, ObjectId } from "@/lib/engine/types";
import { nameOf } from "@/core/engine-table/labels";

export function priorityPrompt(s: GameState): string {
  const top = s.zones.stack[s.zones.stack.length - 1];
  if (top !== undefined) return `${nameOf(s, top)} is on the stack. Respond, or pass to let it resolve.`;
  return s.turn.activeSeat === HUMAN ? "Your move. Glowing cards can be played: tap one, or pass." : "You have priority.";
}

export function objName(s: GameState, id: ObjectId) {
  const o = pmapGet(s.objects, id);
  return o ? nameOf(s, id) : `#${id}`;
}

export function swap<T>(xs: T[], i: number, j: number): T[] {
  if (j < 0 || j >= xs.length) return xs;
  const out = xs.slice();
  [out[i], out[j]] = [out[j], out[i]];
  return out;
}

export function omit<T>(x: Record<number, T>, k: number): Record<number, T> {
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
export function modeCount(s: GameState, d: Decision): number {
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
export function RawAnswer({ d, answer }: { d: Decision; answer: (c: Choice) => void }) {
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

export const HUMAN = 0;
