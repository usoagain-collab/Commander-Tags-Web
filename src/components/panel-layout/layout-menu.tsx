"use client";

// The Layout button (refactor M5b): every panel of the page with where it sits, so a hidden panel can come back;
// up and down to reorder (on phones, the whole column); and Reset layout.
import { useState } from "react";
import { PLACE_LABELS, canStep, type PanelLayout, type Place } from "@/core/layout/panels";
import { MenuLine, PopMenu, usePopMenu } from "./pop-menu";
import type { FrameOps } from "./panel-frame";
import type { Breakpoint } from "./types";
import { LayoutGrid } from "@/components/icons/layout-grid";
import { ArrowUp } from "@/components/icons/arrow-up";
import { ArrowDown } from "@/components/icons/arrow-down";

const MEDIA: Record<Breakpoint, string> = { xl: "(min-width: 1280px)", lg: "(min-width: 1024px)" };
const ORDER: Place[] = ["left", "right", "top", "bottom", "hidden"];

export function LayoutMenu({
  breakpoint,
  panels,
  ops,
  isDefault,
  onReset,
  className = "",
}: {
  breakpoint: Breakpoint;
  panels: { id: string; title: string }[];
  ops: FrameOps;
  isDefault: boolean;
  onReset: () => void;
  className?: string;
}) {
  const m = usePopMenu(290);
  const [wide, setWide] = useState(true);
  const byId = new Map(panels.map((p) => [p.id, p]));
  // Wide screens list the panels in their usual order; phones in the column's order, so up and down read naturally.
  const list = wide ? panels.map((p) => p.id) : ops.layout.order.filter((id) => byId.has(id));
  const scope = wide ? "place" : "shown";
  const layout: PanelLayout = ops.layout;
  return (
    <>
      <button
        ref={m.button}
        type="button"
        onClick={() => {
          setWide(window.matchMedia(MEDIA[breakpoint]).matches);
          m.toggle();
        }}
        aria-haspopup="menu"
        aria-expanded={m.open}
        title="Move, hide or reorder the panels around the cards"
        className={`btn min-h-10 ${className}`}
      >
        <LayoutGrid size={16} aria-hidden />
        {/* Icon only on phones, so the deck toolbar keeps to fewer rows (Dec 5, 2026 review). */}
        <span className="sr-only sm:not-sr-only">Layout</span>
      </button>
      <PopMenu state={m} label="Page layout">
        <p className="px-2.5 pb-1.5 pt-1 text-xs opacity-75">
          {wide ? "Where each panel sits. You can also drag a panel by its name, or use its ⋯ menu." : "Which panels show above the cards, and in what order."}
        </p>
        <ul className="space-y-0.5">
          {list.map((id) => {
            const p = byId.get(id)!;
            const here = layout.place[id];
            return (
              <li key={id} className="flex items-center gap-1.5 rounded px-2.5 py-1 hover:bg-foreground/5">
                <span className="min-w-0 flex-1 truncate">{p.title}</span>
                {wide ? (
                  <select
                    aria-label={`Where ${p.title} sits`}
                    value={here}
                    onChange={(e) => ops.move(id, e.target.value as Place)}
                    className="min-h-9 rounded-md border border-foreground/20 bg-background px-1.5"
                  >
                    {ORDER.map((pl) => (
                      <option key={pl} value={pl}>
                        {PLACE_LABELS[pl]}
                      </option>
                    ))}
                  </select>
                ) : (
                  <label className="flex min-h-9 items-center gap-1.5 text-xs">
                    <input
                      type="checkbox"
                      checked={here !== "hidden"}
                      onChange={(e) => ops.move(id, e.target.checked ? "top" : "hidden")}
                      className="h-4 w-4 accent-accent"
                    />
                    Show
                  </label>
                )}
                <button
                  type="button"
                  aria-label={`Move ${p.title} up`}
                  disabled={here === "hidden" || !canStep(layout, id, -1, scope, ops.available)}
                  onClick={() => ops.step(id, -1, scope)}
                  className="grid h-9 w-9 place-items-center rounded-md border border-foreground/15 disabled:opacity-30"
                >
                  <ArrowUp size={16} aria-hidden />
                </button>
                <button
                  type="button"
                  aria-label={`Move ${p.title} down`}
                  disabled={here === "hidden" || !canStep(layout, id, 1, scope, ops.available)}
                  onClick={() => ops.step(id, 1, scope)}
                  className="grid h-9 w-9 place-items-center rounded-md border border-foreground/15 disabled:opacity-30"
                >
                  <ArrowDown size={16} aria-hidden />
                </button>
              </li>
            );
          })}
        </ul>
        <MenuLine />
        <button
          type="button"
          disabled={isDefault}
          onClick={() => {
            onReset();
            m.close();
          }}
          className="flex min-h-10 w-full items-center rounded px-2.5 text-left hover:bg-foreground/5 disabled:opacity-40"
        >
          Reset layout
        </button>
      </PopMenu>
    </>
  );
}
