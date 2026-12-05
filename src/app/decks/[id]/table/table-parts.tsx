"use client";
// Pieces of the bot table: cards, piles, the life medallion, zone piles, the phase track and the floating preview.

import { useEffect, useState } from "react";
import type { ObjectView } from "@/lib/engine/views";
import type { ObjectId } from "@/lib/engine/types";
import css from "./table.module.css";
import { Crown } from "@/components/icons/crown";
import { Shield } from "@/components/icons/shield";
import { Skull } from "@/components/icons/skull";

export const CARD_W = { lg: 104, md: 84, sm: 64, xs: 46 } as const;
export type CardSize = keyof typeof CARD_W;

const FRAME: Record<string, [string, string]> = {
  W: ["#efe6c8", "#b9ab7f"],
  U: ["#4f86c6", "#1f3f6e"],
  B: ["#57505c", "#1b171f"],
  R: ["#d0644a", "#6e2216"],
  G: ["#4f9a63", "#1d4a2a"],
  M: ["#d8b65a", "#7a5a1c"],
  C: ["#a7a9ad", "#55575c"],
  L: ["#9a7b55", "#4a3720"],
};

/** The frame color a card would have: its mana cost's colors (gold for several), brown for lands. */
export function frameOf(o: Pick<ObjectView, "manaCost" | "typeLine">): [string, string] {
  const colors = new Set((o.manaCost ?? "").match(/[WUBRG]/g) ?? []);
  if (colors.size > 1) return FRAME.M;
  if (colors.size === 1) return FRAME[[...colors][0]];
  if (o.typeLine?.includes("Land")) return FRAME.L;
  return FRAME.C;
}

export function CardBack({ className = "" }: { className?: string }) {
  return (
    <div
      className={`aspect-[5/7] w-full rounded-[7%] border border-black/50 ${className}`}
      style={{ background: "radial-gradient(circle at 50% 45%, #6b4a2a 0 14%, #3a2615 15% 30%, #22160d 31%), #22160d", boxShadow: "inset 0 0 0 3px #120b06, inset 0 0 0 4px rgba(232,181,77,0.35)" }}
    />
  );
}

/** A card's face: its picture when we have one, otherwise a drawn frame with the words that matter. */
export function CardFace({ o, image, size }: { o: ObjectView; image?: string; size: CardSize }) {
  if (o.faceDown && !o.name) return <CardBack />;
  if (image && !o.faceDown) return <img src={image} alt={o.name ?? ""} className="aspect-[5/7] w-full rounded-[5%] object-cover shadow-md shadow-black/60" draggable={false} />;
  const [a, b] = frameOf(o);
  const tiny = size === "xs" || size === "sm";
  return (
    <div className="flex aspect-[5/7] w-full flex-col overflow-hidden rounded-[6%] p-[5%] text-left shadow-md shadow-black/60" style={{ background: `linear-gradient(160deg, ${a}, ${b})` }}>
      <div className="flex flex-1 flex-col rounded-[4%] bg-black/55 p-[6%] text-white">
        <span className={`font-semibold leading-tight ${tiny ? "text-[8px]" : "text-[10px]"} line-clamp-3`}>{o.faceDown ? `${o.name} (face down)` : o.name}</span>
        {!tiny && o.manaCost && <span className="mt-0.5 text-[9px] opacity-80">{o.manaCost.replace(/[{}]/g, "")}</span>}
        <span className={`mt-auto leading-tight opacity-75 ${tiny ? "text-[7px]" : "text-[9px]"} line-clamp-2`}>
          {o.token ? "Token · " : ""}
          {o.typeLine}
        </span>
      </div>
    </div>
  );
}

export type CardState = { playable?: boolean; picked?: boolean; attacking?: boolean; blocking?: boolean };

/** A card on the table. Tapped cards turn sideways and take the room they need. */
export function TableCard({ o, image, size, state = {}, onHover, onClick, label }: { o: ObjectView; image?: string; size: CardSize; state?: CardState; onHover: (o: ObjectView | null) => void; onClick: () => void; label?: string }) {
  const w = CARD_W[size];
  const h = Math.round(w * 1.4);
  const counters = Object.entries(o.counters).filter(([, n]) => n);
  const ring = state.picked ? "ring-[3px] ring-sky-300" : state.attacking ? css.attacking : state.playable ? css.playable : "";
  return (
    <button
      type="button"
      onMouseEnter={() => onHover(o)}
      onMouseLeave={() => onHover(null)}
      onFocus={() => onHover(o)}
      onBlur={() => onHover(null)}
      onClick={onClick}
      aria-label={`${o.name ?? "Face-down card"}${o.tapped ? ", tapped" : ""}`}
      className={`${css.enter} relative shrink-0 transition-[width,transform] duration-200 ${state.attacking ? "z-10" : ""}`}
      style={{ width: o.tapped ? h : w, height: h }}
    >
      <span
        className={`absolute left-0 top-0 block rounded-[6%] transition-transform duration-200 ${ring}`}
        style={{ width: w, transform: o.tapped ? `translateX(${(h - w) / 2}px) rotate(90deg)` : undefined, transformOrigin: "50% 50%" }}
      >
        <span className={o.tapped ? "block brightness-[0.8] saturate-[0.85]" : "block"}>
          <CardFace o={o} image={image} size={size} />
        </span>
        {o.commander && <span className="absolute left-1 top-1 rounded-full bg-black/80 px-1.5 text-[10px] text-accent"><Crown size={11} aria-label="Commander" className="my-0.5" /></span>}
        {o.summoningSick && o.zone === "battlefield" && o.typeLine?.includes("Creature") && (
          <span className="absolute right-1 top-1 rounded-full bg-black/75 px-1 text-[9px] text-white/80" title="Summoning sick">
            zz
          </span>
        )}
        {state.blocking && <span className="absolute left-1/2 top-1 -translate-x-1/2 rounded-full bg-sky-700 px-1.5 text-[10px] text-white"><Shield size={11} aria-label="Blocking" className="my-0.5" /></span>}
      </span>
      {(o.power != null || counters.length > 0 || o.damage > 0) && (
        <span className="pointer-events-none absolute bottom-0.5 right-0.5 flex flex-col items-end gap-0.5 text-[10px] font-semibold">
          {counters.map(([k, n]) => (
            <span key={k} className="rounded-full bg-violet-700/95 px-1.5 text-white">
              {n} {k}
            </span>
          ))}
          {o.damage > 0 && <span className="rounded-full bg-red-700 px-1.5 text-white">−{o.damage}</span>}
          {o.power != null && (
            <span className="rounded-md border border-accent/50 bg-black/85 px-1.5 text-white tabular-nums">
              {o.power}/{o.toughness}
            </span>
          )}
        </span>
      )}
      {label && <span className="absolute -bottom-1 left-1/2 -translate-x-1/2 rounded-full bg-black/80 px-1.5 text-[10px] text-white">{label}</span>}
    </button>
  );
}

/** Lands (and other same-name cards) stacked in piles by name, tapped ones in their own pile. A tap uses the pile's first card. */
export function Piles({ cards, size, render }: { cards: ObjectView[]; size: CardSize; render: (o: ObjectView, count: number, size: CardSize) => React.ReactNode }) {
  const piles = new Map<string, ObjectView[]>();
  for (const o of cards) {
    const counters = Object.values(o.counters).some(Boolean);
    const k = counters || o.damage ? `#${o.id}` : `${o.name}|${o.tapped}`;
    piles.set(k, [...(piles.get(k) ?? []), o]);
  }
  return (
    <>
      {[...piles.values()].map((p) => {
        const depth = p[0].tapped ? 0 : Math.min(p.length - 1, 3);
        return (
          <div key={p[0].id} className="relative shrink-0" style={{ paddingTop: depth * 4, paddingLeft: depth * 4 }}>
            {Array.from({ length: depth }, (_, i) => (
              <span key={i} className="absolute opacity-80" style={{ top: i * 4, left: i * 4, width: CARD_W[size] }}>
                <CardBack />
              </span>
            ))}
            <div className="relative">{render(p[0], p.length, size)}</div>
          </div>
        );
      })}
    </>
  );
}

/** Life in a ring of the commander's colors. It flashes when it changes. */
export function Medallion({ life, poison, colors, active, lost, big }: { life: number; poison: number; colors: string[]; active: boolean; lost: boolean; big?: boolean }) {
  const stops = (colors.length ? colors : ["C"]).map((c) => FRAME[c]?.[0] ?? FRAME.C[0]);
  const ring = stops.length === 1 ? stops[0] : `conic-gradient(${[...stops, stops[0]].join(", ")})`;
  const d = big ? 64 : 48;
  return (
    <div className={`relative grid shrink-0 place-items-center rounded-full ${active ? "shadow-[0_0_18px_4px_rgba(232,181,77,0.45)]" : ""} ${lost ? "grayscale" : ""}`} style={{ width: d, height: d, background: ring }}>
      <div className="grid place-items-center rounded-full bg-[#0c0f0e]" style={{ width: d - 8, height: d - 8 }}>
        <span key={life} className={`${css.bump} font-display font-semibold tabular-nums leading-none text-accent ${big ? "text-2xl" : "text-lg"}`}>
          {life}
        </span>
      </div>
      {poison > 0 && <span className="absolute -bottom-1 -right-1 rounded-full bg-green-800 px-1.5 text-[10px] text-green-100"><Skull size={10} aria-label="Poison" className="mr-0.5 inline-block align-[-1px]" />{poison}</span>}
    </div>
  );
}

/** Library, graveyard or exile as a small pile with its count. Opens a list when it has public cards. */
export function ZonePile({ label, count, top, image, onOpen }: { label: string; count: number; top?: ObjectView; image?: string; onOpen?: () => void }) {
  return (
    <button type="button" onClick={onOpen} disabled={!onOpen} className="group flex w-11 shrink-0 flex-col items-center gap-0.5 disabled:cursor-default" title={`${label}: ${count}`}>
      <span className="relative block w-full">
        {count === 0 ? <span className="block aspect-[5/7] w-full rounded-[7%] border border-dashed border-white/15" /> : top ? <CardFace o={top} image={image} size="xs" /> : <CardBack />}
        <span className="absolute -right-1.5 -top-1.5 min-w-5 rounded-full bg-black/85 px-1 text-center text-[10px] font-semibold tabular-nums text-white">{count}</span>
      </span>
      <span className="text-[10px] text-white/60 group-enabled:group-hover:text-white/85">{label}</span>
    </button>
  );
}

const TRACK: { label: string; steps: string[] }[] = [
  { label: "Untap", steps: ["untap"] },
  { label: "Upkeep", steps: ["upkeep"] },
  { label: "Draw", steps: ["draw"] },
  { label: "Main", steps: ["main1"] },
  { label: "Combat", steps: ["beginCombat", "declareAttackers", "declareBlockers", "combatDamage", "endCombat"] },
  { label: "Main 2", steps: ["main2"] },
  { label: "End", steps: ["end", "cleanup"] },
];

export function PhaseTrack({ step, mine }: { step: string; mine: boolean }) {
  return (
    <ol className="flex items-center gap-0.5 text-[10px]" aria-label="Turn steps">
      {TRACK.map((t) => {
        const on = t.steps.includes(step);
        return (
          <li key={t.label} aria-current={on ? "step" : undefined} className={`rounded-full px-2 py-0.5 transition-colors ${on ? (mine ? "bg-accent font-semibold text-accent-ink" : "bg-white/85 font-semibold text-black") : "text-white/45"}`}>
            {t.label}
          </li>
        );
      })}
    </ol>
  );
}

/** The big card beside the mouse, on the side away from it. Takes no clicks. */
export function FloatingPreview({ o, image, text }: { o: ObjectView | null; image?: string; text?: string }) {
  const [side, setSide] = useState<"left" | "right">("right");
  useEffect(() => {
    const move = (e: MouseEvent) => setSide(e.clientX > window.innerWidth / 2 ? "left" : "right");
    window.addEventListener("mousemove", move);
    return () => window.removeEventListener("mousemove", move);
  }, []);
  if (!o || (o.faceDown && !o.name)) return null;
  return (
    <div className={`pointer-events-none fixed top-1/2 z-[60] hidden w-64 -translate-y-1/2 md:block ${side === "left" ? "left-4" : "right-4"}`}>
      <CardFace o={o} image={image} size="lg" />
      {(!image || o.manual) && (o.text || o.manual) && (
        <div className={`${css.glass} mt-2 rounded-lg p-2 text-xs leading-snug text-white`}>
          {!image && <p className="whitespace-pre-line">{text ?? o.text}</p>}
          {o.manual && <p className="mt-1 text-amber-300">By hand: {o.manual}</p>}
        </div>
      )}
    </div>
  );
}

/** Cards in a zone you opened (graveyard, exile), as a glass sheet. */
export function ZoneSheet({ title, cards, render, onClose }: { title: string; cards: ObjectView[]; render: (o: ObjectView) => React.ReactNode; onClose: () => void }) {
  useEffect(() => {
    const key = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", key);
    return () => window.removeEventListener("keydown", key);
  }, [onClose]);
  return (
    <div className="fixed inset-0 z-[55] grid place-items-center p-4">
      <button type="button" aria-label="Close" className="absolute inset-0 cursor-default bg-black/50" onClick={onClose} />
      <div role="dialog" aria-label={title} className={`${css.glass} relative max-h-[80vh] w-full max-w-3xl overflow-y-auto rounded-xl p-4`}>
        <div className="mb-3 flex items-center justify-between">
          <h2 className="font-display text-lg text-white">
            {title} <span className="text-white/50">({cards.length})</span>
          </h2>
          <button type="button" className="btn" onClick={onClose}>
            Close
          </button>
        </div>
        <div className="flex flex-wrap gap-2">{cards.map(render)}</div>
      </div>
    </div>
  );
}

export function idsOf(xs: { id: ObjectId }[]): Set<ObjectId> {
  return new Set(xs.map((x) => x.id));
}
