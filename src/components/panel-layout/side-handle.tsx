"use client";

import { useRef } from "react";
import { clampSide, SIDE_MAX, SIDE_MIN, type Side } from "@/core/layout/panels";

/**
 * The bar between a side column and the cards. Drag to resize, arrow keys too, double-click for the standard size.
 * The left column's bar sits on its right edge, the right column's on its left edge.
 */
export function SideHandle({ side, standard, onDrag, onDone }: { side: Side; standard: number; onDrag: (px: number) => void; onDone: (px: number) => void }) {
  const start = useRef<{ x: number; width: number; last: number } | null>(null);
  const widthNow = (el: HTMLElement) => el.parentElement?.getBoundingClientRect().width ?? standard;
  const sign = side === "left" ? 1 : -1;

  return (
    <div
      role="separator"
      aria-orientation="vertical"
      aria-label={`${side === "left" ? "Left" : "Right"} column width`}
      aria-valuemin={SIDE_MIN}
      aria-valuemax={SIDE_MAX}
      tabIndex={0}
      title="Drag to resize. Double-click for the standard size."
      onPointerDown={(e) => {
        e.preventDefault();
        e.currentTarget.setPointerCapture(e.pointerId);
        const width = widthNow(e.currentTarget);
        start.current = { x: e.clientX, width, last: width };
      }}
      onPointerMove={(e) => {
        if (!start.current) return;
        start.current.last = clampSide(start.current.width + sign * (e.clientX - start.current.x));
        onDrag(start.current.last);
      }}
      onPointerUp={() => {
        if (start.current && start.current.last !== start.current.width) onDone(start.current.last);
        start.current = null;
      }}
      onDoubleClick={() => onDone(standard)}
      onKeyDown={(e) => {
        if (e.key !== "ArrowLeft" && e.key !== "ArrowRight") return;
        e.preventDefault();
        const wider = (e.key === "ArrowRight") === (side === "left");
        onDone(clampSide(widthNow(e.currentTarget) + (wider ? 20 : -20)));
      }}
      className={`group absolute bottom-0 top-0 z-10 w-4 cursor-col-resize touch-none ${side === "left" ? "-right-5" : "-left-5"}`}
    >
      <span aria-hidden className="absolute inset-y-0 left-1/2 w-px bg-foreground/10 group-hover:bg-accent group-focus-visible:bg-accent" />
      <span aria-hidden className="sticky top-[50vh] mx-auto block h-12 w-1.5 rounded-full bg-foreground/30 group-hover:bg-accent" />
    </div>
  );
}
