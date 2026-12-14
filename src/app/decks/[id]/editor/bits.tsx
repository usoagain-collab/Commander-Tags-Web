"use client";

// Small pieces of the editor's screen (refactor M5a): header and fold buttons, the save indicator and the
// below-target question.
import { useEffect, useState } from "react";
import type { SaveStatus } from "@/lib/deck/use-autosave";

export function HeaderButton({
  onClick,
  active,
  disabled,
  title,
  label,
  className = "",
  children,
}: {
  onClick: () => void;
  active?: boolean;
  disabled?: boolean;
  title?: string;
  /** The button's name when it shows only an icon on some screens. */
  label?: string;
  className?: string;
  children: React.ReactNode;
}) {
  return (
    <button onClick={onClick} disabled={disabled} title={title} aria-label={label} aria-pressed={active} className={`btn ${className}`}>
      {children}
    </button>
  );
}

export function FoldTab({ active, onClick, children }: { active: boolean; onClick: () => void; children: React.ReactNode }) {
  return (
    <button type="button" onClick={onClick} aria-expanded={active} className={`btn min-w-0 flex-1 ${active ? "border-accent text-accent" : ""}`}>
      {children}
    </button>
  );
}

export function SaveIndicator({ status, onRetry }: { status: SaveStatus; onRetry: () => void }) {
  if (status.state === "error") {
    return (
      <span className="flex items-center gap-2 text-red-400" title={status.error}>
        Not saved ({status.pending} {status.pending === 1 ? "change" : "changes"})
        <button onClick={onRetry} className="rounded border border-red-400/50 px-2 py-0.5">
          Retry
        </button>
      </span>
    );
  }
  return (
    <span className={`hidden text-[13px] sm:inline ${status.state === "saving" ? "text-amber-400" : "text-green-400"}`} aria-live="polite">
      {status.state === "saving" ? "Saving…" : "✓ Saved"}
    </span>
  );
}

/** Asks before a manual removal puts a role below target; "Don't warn me again" turns it off (also in Settings). */
export function BelowTargetDialog({ lines, onCancel, onRemove }: { lines: string[]; onCancel: () => void; onRemove: (stopWarning: boolean) => void }) {
  const [stop, setStop] = useState(false);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && onCancel();
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onCancel]);
  return (
    <div role="alertdialog" aria-label="Role below target" className="fixed inset-0 z-[70] flex items-center justify-center bg-black/50 p-4" onClick={(e) => e.target === e.currentTarget && onCancel()}>
      <div className="panel w-full max-w-md space-y-3 bg-panel-raised p-5 text-sm">
        <h3 className="display text-xl">Remove anyway?</h3>
        <ul className="list-disc pl-5 text-amber-800 dark:text-amber-300">
          {lines.map((l) => (
            <li key={l}>{l}</li>
          ))}
        </ul>
        <label className="flex min-h-11 items-center gap-2">
          <input type="checkbox" checked={stop} onChange={(e) => setStop(e.target.checked)} className="h-5 w-5" />
          Don&apos;t warn me again
        </label>
        <div className="grid grid-cols-2 gap-2">
          <button type="button" autoFocus className="btn min-h-11" onClick={onCancel}>
            Keep it
          </button>
          <button type="button" className="btn min-h-11 border-red-400 text-red-400" onClick={() => onRemove(stop)}>
            Remove
          </button>
        </div>
      </div>
    </div>
  );
}
