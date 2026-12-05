"use client";

// Dragging a panel by its header (desktop, mouse only): after 6 px the five drop places appear over the page, and
// letting go over one moves the panel there. Escape cancels. Phones use the panel's ⋯ menu instead.
import { useEffect, useRef, useState } from "react";
import { PLACE_LABELS, type Place } from "@/core/layout/panels";

const ZONES: { place: Place; className: string }[] = [
  { place: "left", className: "left-0 top-0 bottom-0 w-[22vw]" },
  { place: "right", className: "right-0 top-0 bottom-0 w-[22vw]" },
  { place: "top", className: "left-[23vw] right-[23vw] top-0 h-[26vh]" },
  { place: "bottom", className: "left-[23vw] right-[23vw] bottom-0 h-[26vh]" },
  { place: "hidden", className: "left-1/2 top-1/2 h-36 w-56 -translate-x-1/2 -translate-y-1/2" },
];

const zoneAt = (x: number, y: number): Place | null => {
  const el = document.elementFromPoint(x, y)?.closest("[data-drop-place]");
  return (el?.getAttribute("data-drop-place") as Place | null) ?? null;
};

export function usePanelDrag(onDrop: (id: string, to: Place) => void) {
  const [dragging, setDragging] = useState<string | null>(null);
  const [over, setOver] = useState<Place | null>(null);
  const press = useRef<{ id: string; x: number; y: number; live: boolean } | null>(null);
  const drop = useRef(onDrop);
  drop.current = onDrop;

  useEffect(() => {
    const onMove = (e: PointerEvent) => {
      const p = press.current;
      if (!p) return;
      if (!p.live) {
        if (Math.hypot(e.clientX - p.x, e.clientY - p.y) < 6) return;
        p.live = true;
        setDragging(p.id);
      }
      setOver(zoneAt(e.clientX, e.clientY));
    };
    const end = (e: PointerEvent) => {
      const p = press.current;
      press.current = null;
      if (!p?.live) return;
      const to = zoneAt(e.clientX, e.clientY);
      setDragging(null);
      setOver(null);
      if (to) drop.current(p.id, to);
      // The click that ends a drag mustn't also press the button it lands on.
      const swallow = (c: Event) => {
        c.stopPropagation();
        c.preventDefault();
      };
      window.addEventListener("click", swallow, { capture: true, once: true });
      setTimeout(() => window.removeEventListener("click", swallow, { capture: true }), 0);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "Escape" || !press.current?.live) return;
      e.stopPropagation();
      press.current = null;
      setDragging(null);
      setOver(null);
    };
    window.addEventListener("pointermove", onMove);
    window.addEventListener("pointerup", end);
    window.addEventListener("pointercancel", end);
    window.addEventListener("keydown", onKey, true);
    return () => {
      window.removeEventListener("pointermove", onMove);
      window.removeEventListener("pointerup", end);
      window.removeEventListener("pointercancel", end);
      window.removeEventListener("keydown", onKey, true);
    };
  }, []);

  const start = (id: string, e: React.PointerEvent) => {
    if (e.pointerType !== "mouse" || e.button !== 0) return;
    if ((e.target as Element).closest("button, a, input, select, textarea")) return;
    // No text selection while dragging a panel by its name.
    e.preventDefault();
    press.current = { id, x: e.clientX, y: e.clientY, live: false };
  };
  return { dragging, over, start };
}

export function DropZones({ title, over, current }: { title: string; over: Place | null; current: Place }) {
  return (
    <div className="pointer-events-none fixed inset-0 z-[65] select-none" aria-live="polite">
      <p className="sr-only">Moving {title}. Let go over a place.</p>
      {ZONES.map((z) => (
        <div
          key={z.place}
          data-drop-place={z.place}
          className={`pointer-events-auto fixed grid place-items-center rounded-xl border-2 border-dashed text-sm font-medium backdrop-blur-sm transition-colors ${z.className} ${
            over === z.place ? "border-accent bg-accent/25" : "border-foreground/30 bg-background/60"
          }`}
        >
          <span>
            {z.place === "hidden" ? "Hide" : PLACE_LABELS[z.place]}
            {current === z.place ? " (here now)" : ""}
          </span>
        </div>
      ))}
    </div>
  );
}
