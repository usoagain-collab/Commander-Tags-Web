"use client";

// Engine table pieces: buttons, hand, seat notes and view helpers (split from engine-table.tsx, refactor M5a).
import { useEffect, useState } from "react";
import { view, type ObjectView } from "@/lib/engine/views";
import type { Decision, ObjectId } from "@/lib/engine/types";
import css from "./table.module.css";
import { Crown } from "@/components/icons/crown";

/** Phones and small windows get smaller cards on the table. */
export function useNarrow(): boolean {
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

export const shortName = (n: string) => n.replace(/ \(.*\)$/, "");

export function TopBtn({ children, onClick, title, on }: { children: React.ReactNode; onClick: () => void; title: string; on?: boolean }) {
  return (
    <button type="button" title={title} aria-pressed={on} onClick={onClick} className={`rounded-md px-2 py-1 text-xs ${on ? "bg-accent text-accent-ink" : "text-white/75 hover:bg-white/10 hover:text-white"}`}>
      {children}
    </button>
  );
}

export function BigBtn({ children, onClick }: { children: React.ReactNode; onClick: () => void }) {
  return (
    <button
      type="button"
      onClick={onClick}
      className="grid size-20 place-items-center rounded-full border-2 border-white/30 bg-accent font-display text-base font-semibold text-accent-ink shadow-[0_6px_24px_color-mix(in_srgb,var(--accent)_35%,transparent)] transition hover:brightness-110 active:scale-95"
    >
      {children}
    </button>
  );
}

export function Row({ children, big }: { children: React.ReactNode; big?: boolean }) {
  return <div className={`flex flex-wrap items-end gap-1.5 ${big ? "min-h-[7.5rem] content-start" : "empty:hidden"}`}>{children}</div>;
}

/** Your hand, fanned like you're holding it. Scrolls sideways when it gets big. */
export function Hand({ cards, render, focus }: { cards: ObjectView[]; render: (o: ObjectView) => React.ReactNode; focus: ObjectId | null }) {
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

export function SeatNotes({ seat, casts, column }: { seat: ReturnType<typeof view>["seats"][number]; casts: ReturnType<typeof view>["commanderCasts"]; column?: boolean }) {
  const tax = casts.filter((c) => c.owner === seat.seat && c.casts > 0);
  const pool = Object.entries(seat.pool).filter(([, n]) => typeof n === "number" && n > 0);
  const notes = [
    ...(pool.length ? [<span key="pool" className="rounded bg-white/10 px-1 text-white/85">Pool {pool.map(([k, n]) => `${n}${k}`).join(" ")}</span>] : []),
    ...seat.commanderDamage.filter((c) => c.total > 0).map((c) => (
      <span key={`d${c.commander}`} className="text-red-300" title={`Commander damage from ${c.commander}`}>
        <Crown size={12} aria-hidden className="mr-0.5 inline-block align-[-1px]" />
        {c.total} {column ? "" : `from ${c.commander}`}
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

export function findView(v: ReturnType<typeof view>, id: ObjectId): ObjectView | null {
  const all = [...v.battlefield, ...v.stack, ...v.exile, ...v.command, ...v.seats.flatMap((x) => [...x.hand, ...x.graveyard, ...x.knownLibrary])];
  return all.find((o) => o.id === id) ?? null;
}

export function selectableIds(d: Decision | null): Set<ObjectId> {
  if (!d || d.kind === "priority") return new Set();
  const ids = [...(d.candidates ?? []), ...(d.refs ?? []).flatMap((r) => ("o" in r ? [r.o] : [])), ...(d.blockOptions ?? []).map((b) => b.blocker)];
  return new Set(ids);
}
