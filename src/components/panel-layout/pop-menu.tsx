"use client";

// A small menu drawn in a portal next to the button that opened it, so a scrolling side column can't clip it.
// Closes on Escape, a click outside, scrolling or resizing.
import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { Check } from "@/components/icons/check";

export function usePopMenu(width = 220) {
  const button = useRef<HTMLButtonElement>(null);
  const menu = useRef<HTMLDivElement>(null);
  const [at, setAt] = useState<{ left: number; top: number } | null>(null);
  const close = () => setAt(null);
  const toggle = () => {
    if (at) return close();
    const r = button.current?.getBoundingClientRect();
    if (!r) return;
    const left = Math.max(8, Math.min(r.right - width, window.innerWidth - width - 8));
    setAt({ left, top: r.bottom + 4 });
  };
  useEffect(() => {
    if (!at) return;
    const onDown = (e: PointerEvent) => {
      const t = e.target as Node;
      if (!menu.current?.contains(t) && !button.current?.contains(t)) setAt(null);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      e.stopPropagation();
      setAt(null);
      button.current?.focus();
    };
    const onMove = (e: Event) => {
      // Scrolling inside the menu itself is fine; scrolling the page keeps the menu by its button (phones scroll a
      // little on their own as the address bar slides), and closes it once the button is off screen.
      if (e.target instanceof Node && menu.current?.contains(e.target)) return;
      const r = button.current?.getBoundingClientRect();
      if (!r || r.bottom < 0 || r.top > window.innerHeight) return setAt(null);
      const box = menu.current?.getBoundingClientRect();
      const below = r.bottom + 4;
      const top = box && below + box.height > window.innerHeight - 8 ? Math.max(8, r.top - box.height - 4) : below;
      setAt((cur) => (cur && Math.abs(cur.top - top) < 1 ? cur : cur && { ...cur, top }));
    };
    // Keep it inside the window when it would run off the bottom.
    const box = menu.current?.getBoundingClientRect();
    if (box && box.bottom > window.innerHeight - 8) {
      const r = button.current?.getBoundingClientRect();
      const top = Math.max(8, (r?.top ?? window.innerHeight) - box.height - 4);
      if (Math.abs(top - at.top) > 1) setAt({ ...at, top });
    }
    document.addEventListener("pointerdown", onDown, true);
    document.addEventListener("keydown", onKey, true);
    window.addEventListener("scroll", onMove, true);
    window.addEventListener("resize", close);
    return () => {
      document.removeEventListener("pointerdown", onDown, true);
      document.removeEventListener("keydown", onKey, true);
      window.removeEventListener("scroll", onMove, true);
      window.removeEventListener("resize", close);
    };
  }, [at]);
  return { button, menu, at, open: at !== null, toggle, close, width };
}

export function PopMenu({ state, label, children }: { state: ReturnType<typeof usePopMenu>; label: string; children: React.ReactNode }) {
  if (!state.at) return null;
  return createPortal(
    <div
      ref={state.menu}
      role="menu"
      aria-label={label}
      style={{ left: state.at.left, top: state.at.top, width: state.width }}
      className="fixed z-[70] max-h-[80vh] overflow-y-auto rounded-lg border border-foreground/15 bg-background p-1.5 text-sm shadow-xl"
    >
      {children}
    </div>,
    document.body,
  );
}

export function MenuItem({ onClick, disabled, checked, children }: { onClick: () => void; disabled?: boolean; checked?: boolean; children: React.ReactNode }) {
  return (
    <button
      type="button"
      role={checked === undefined ? "menuitem" : "menuitemradio"}
      aria-checked={checked}
      disabled={disabled}
      onClick={onClick}
      className={`flex min-h-10 w-full items-center gap-2 rounded px-2.5 text-left hover:bg-foreground/5 disabled:cursor-default disabled:opacity-40 disabled:hover:bg-transparent ${checked ? "text-accent" : ""}`}
    >
      {checked !== undefined && (
        <span aria-hidden className="flex w-3.5 justify-center">
          {checked && <Check size={14} />}
        </span>
      )}
      {children}
    </button>
  );
}

export const MenuHeading = ({ children }: { children: React.ReactNode }) => <p className="eyebrow px-2.5 pb-1 pt-1.5">{children}</p>;
export const MenuLine = () => <hr className="my-1 border-foreground/10" />;
