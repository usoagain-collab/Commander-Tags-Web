"use client";

// The shared page layout (refactor M5b), used by the deck page and the collection: the cards always in the middle,
// and each panel left, right, above, below or hidden, as the user chooses. Side columns keep drag-to-resize; the
// top and bottom strips show the wide versions. Below the breakpoint the page is one column, drawn by the page
// itself (NarrowStack, or its own). The layout itself is plain data from src/core/layout/panels.ts.
import { useMemo, useRef, useState } from "react";
import {
  movePanel,
  panelsIn,
  setSideWidth,
  stageOf,
  stepPanel,
  toggleCollapsed,
  SIDE_COLLAPSED,
  SIDE_EXPANDED,
  type PanelLayout,
  type PanelStage,
  type Place,
  type Side,
} from "@/core/layout/panels";
import { PanelFrame, type FrameOps } from "./panel-frame";
import { SideHandle } from "./side-handle";
import { DropZones, usePanelDrag } from "./drop-zones";
import type { Breakpoint, ShellPanel } from "./types";

/** Written out whole so Tailwind sees each class. Each side column leaves the cards some room. */
const COLUMNS: Record<Breakpoint, Record<"none" | "left" | "right" | "both", string>> = {
  xl: {
    none: "",
    left: "xl:grid-cols-[min(var(--left),calc(100vw_-_500px))_minmax(0,1fr)]",
    right: "xl:grid-cols-[minmax(0,1fr)_min(var(--right),calc(100vw_-_500px))]",
    both: "xl:grid-cols-[min(var(--left),calc(50vw_-_250px))_minmax(0,1fr)_min(var(--right),calc(50vw_-_250px))]",
  },
  lg: {
    none: "",
    left: "lg:grid-cols-[min(var(--left),calc(100vw_-_460px))_minmax(0,1fr)]",
    right: "lg:grid-cols-[minmax(0,1fr)_min(var(--right),calc(100vw_-_460px))]",
    both: "lg:grid-cols-[min(var(--left),calc(50vw_-_230px))_minmax(0,1fr)_min(var(--right),calc(50vw_-_230px))]",
  },
};
const WIDE_ONLY: Record<Breakpoint, string> = { xl: "hidden xl:block", lg: "hidden lg:block" };

/** The moves every frame and the Layout menu share. */
export function useFrameOps(layout: PanelLayout, available: ReadonlySet<string>, onLayout: (l: PanelLayout) => void): FrameOps {
  return {
    layout,
    available,
    move: (id, to) => onLayout(movePanel(layout, id, to)),
    step: (id, dir, scope) => onLayout(stepPanel(layout, id, dir, scope, available)),
    toggle: (id) => onLayout(toggleCollapsed(layout, id)),
  };
}

export function PanelShell({
  breakpoint,
  panels,
  layout,
  onLayout,
  standardWidths,
  className = "",
  children,
}: {
  breakpoint: Breakpoint;
  /** The panels this page can show right now, in any order. */
  panels: ShellPanel[];
  layout: PanelLayout;
  onLayout: (l: PanelLayout) => void;
  /** What a double-click on a column's resize bar goes back to. */
  standardWidths: Record<Side, number>;
  className?: string;
  /** The middle: the cards. */
  children: React.ReactNode;
}) {
  const byId = useMemo(() => new Map(panels.map((p) => [p.id, p])), [panels]);
  const available = useMemo(() => new Set(panels.map((p) => p.id)), [panels]);
  const grid = useRef<HTMLDivElement>(null);
  // While a resize bar is dragged, the width changes through the CSS variable only; the stage only when it crosses a size.
  const [dragStage, setDragStage] = useState<Partial<Record<Side, PanelStage>>>({});
  const ops = useFrameOps(layout, available, onLayout);
  const drag = usePanelDrag((id, to) => ops.move(id, to));
  const frameOps: FrameOps = { ...ops, startDrag: drag.start };

  const at = (place: Place) => panelsIn(layout, place, available).map((id) => byId.get(id)!);
  const left = at("left");
  const right = at("right");
  const cols = left.length && right.length ? "both" : left.length ? "left" : right.length ? "right" : "none";

  const resize = (side: Side, px: number) => {
    grid.current?.style.setProperty(`--${side}`, `${px}px`);
    setDragStage((s) => ({ ...s, [side]: stageOf(px) }));
  };
  const setWidth = (side: Side, px: number) => {
    grid.current?.style.setProperty(`--${side}`, `${px}px`);
    setDragStage((s) => ({ ...s, [side]: undefined }));
    onLayout(setSideWidth(layout, side, px));
  };

  const sideColumn = (side: Side, list: ShellPanel[]) => {
    const stage = dragStage[side] ?? stageOf(layout.widths[side]);
    const slim = list.some((p) => p.slim);
    return (
      <aside data-place={side} aria-label={`${side === "left" ? "Left" : "Right"} panels`} className={`relative min-w-0 ${WIDE_ONLY[breakpoint]}`}>
        <SideHandle side={side} standard={standardWidths[side]} onDrag={(px) => resize(side, px)} onDone={(px) => setWidth(side, px)} />
        <div className={`sticky top-6 max-h-[calc(100vh-3rem)] overflow-y-auto pb-6 ${side === "left" ? "pr-1" : "pl-1"}`}>
          {slim && stage === "full" && (
            <button
              type="button"
              onClick={() => setWidth(side, SIDE_COLLAPSED)}
              className={`mb-2 min-h-8 text-[13px] underline opacity-80 hover:opacity-100 ${side === "right" ? "ml-auto block" : ""}`}
              title="Shrink this column so the cards get the room"
            >
              {side === "left" ? "‹ Collapse" : "Collapse ›"}
            </button>
          )}
          {/* Dragged wider, the column flows into more columns, so more of it shows at once. */}
          <div className="gap-x-6 [column-width:250px] [&_h2]:break-after-avoid [&_li]:break-inside-avoid">
            {list.map((p, i) => {
              const ps = p.slim ? stage : "full";
              return (
                <div key={p.id} className={i ? "mt-6 border-t border-foreground/10 pt-4" : ""}>
                  <PanelFrame id={p.id} title={p.title} where="side" ops={frameOps}>
                    {p.render({ where: "side", stage: ps, expand: () => setWidth(side, SIDE_EXPANDED) })}
                  </PanelFrame>
                </div>
              );
            })}
          </div>
        </div>
      </aside>
    );
  };

  const strip = (place: "top" | "bottom", list: ShellPanel[]) =>
    list.length > 0 && (
      <div data-place={place} aria-label={`Panels ${place === "top" ? "above" : "below"} the cards`} className={`${WIDE_ONLY[breakpoint]} ${place === "top" ? "mb-6" : "mt-6"}`}>
        <div className="flex flex-wrap items-start gap-4">
          {list.map((p) => (
            <div key={p.id} className={`min-w-[280px] flex-1 ${p.strip === "full" ? "basis-full" : "basis-[420px]"}`}>
              <PanelFrame id={p.id} title={p.title} where="wide" ops={frameOps}>
                <div className="gap-x-6 [column-width:250px] [&_h2]:break-after-avoid [&_li]:break-inside-avoid">{p.render({ where: "wide", stage: "full", expand: () => {} })}</div>
              </PanelFrame>
            </div>
          ))}
        </div>
      </div>
    );

  return (
    <div className={className}>
      {strip("top", at("top"))}
      <div
        ref={grid}
        style={{ "--left": `${layout.widths.left}px`, "--right": `${layout.widths.right}px` } as React.CSSProperties}
        className={`grid gap-6 ${COLUMNS[breakpoint][cols]}`}
      >
        {left.length > 0 && sideColumn("left", left)}
        <div className="min-w-0">{children}</div>
        {right.length > 0 && sideColumn("right", right)}
      </div>
      {strip("bottom", at("bottom"))}
      {drag.dragging && <DropZones title={byId.get(drag.dragging)?.title ?? "panel"} over={drag.over} current={layout.place[drag.dragging]} />}
    </div>
  );
}

/** Phones and narrow windows: every shown panel in one column, in the user's order, each folding shut. */
export function NarrowStack({ breakpoint, panels, layout, onLayout }: { breakpoint: Breakpoint; panels: ShellPanel[]; layout: PanelLayout; onLayout: (l: PanelLayout) => void }) {
  const byId = new Map(panels.map((p) => [p.id, p]));
  const available = new Set(byId.keys());
  const ops = useFrameOps(layout, available, onLayout);
  const list = layout.order.filter((id) => layout.place[id] !== "hidden" && available.has(id));
  if (!list.length) return null;
  return (
    <div className={`mb-4 space-y-3 ${breakpoint === "xl" ? "xl:hidden" : "lg:hidden"}`}>
      {list.map((id) => {
        const p = byId.get(id)!;
        return (
          <PanelFrame key={id} id={id} title={p.title} where="narrow" ops={ops}>
            {p.render({ where: "narrow", stage: "full", expand: () => {} })}
          </PanelFrame>
        );
      })}
    </div>
  );
}
