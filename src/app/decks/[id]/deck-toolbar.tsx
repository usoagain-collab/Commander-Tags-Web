"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { browserApi } from "@/api/browser";
import type { Json } from "@/api/db";
import {
  GROUP_LABELS,
  SORT_LABELS,
  VIEW_LABELS,
  type GroupBy,
  type SortBy,
  type ViewMode,
  type ViewSettings,
} from "@/core/deck/grouping";
import { PREVIEW_LABELS, type PreviewMode } from "@/lib/tags/layout-prefs";

/**
 * Everything remembered in profiles.tag_view: View / Group / Sort and the top-tags switches. One writer for the
 * whole object, so changing one setting can't overwrite another that was changed a moment earlier.
 */
export function useTagViewPrefs(savedTagView: Record<string, unknown>, userId: string | null) {
  const api = browserApi();
  const [prefs, setPrefs] = useState<Record<string, unknown>>(savedTagView);
  // Only the keys changed here are saved, on top of the latest copy in the database, so two open pages (a deck and
  // the collection, say) don't overwrite each other's choices.
  const dirty = useRef(new Set<string>());

  useEffect(() => {
    if (!userId || dirty.current.size === 0) return;
    // Supabase only sends a query once something awaits it, so the await here is what makes the save happen.
    const timer = setTimeout(async () => {
      const keys = [...dirty.current];
      dirty.current.clear();
      const patch = Object.fromEntries(keys.map((k) => [k, (prefs[k] ?? null) as Json]));
      await api.profiles.setTagView(userId, patch);
    }, 400);
    return () => clearTimeout(timer);
  }, [prefs, api, userId]);

  const update = useCallback((patch: Record<string, unknown>) => {
    for (const k of Object.keys(patch)) dirty.current.add(k);
    setPrefs((p) => ({ ...p, ...patch }));
  }, []);
  return [prefs, update] as const;
}

/** Hidden tags ("o:<slug>" / "a:<slug>"), saved to profiles.hidden_tags. */
export function useHiddenTags(initial: string[], userId: string | null) {
  const api = browserApi();
  const [hidden, setHidden] = useState<Set<string>>(() => new Set(initial));
  const first = useRef(true);

  useEffect(() => {
    if (first.current) {
      first.current = false;
      return;
    }
    if (!userId) return;
    const timer = setTimeout(async () => {
      await api.profiles.update(userId, { hidden_tags: [...hidden] });
    }, 400);
    return () => clearTimeout(timer);
  }, [hidden, api, userId]);

  const toggle = useCallback(
    (key: string) =>
      setHidden((h) => {
        const next = new Set(h);
        if (next.has(key)) next.delete(key);
        else next.add(key);
        return next;
      }),
    [],
  );
  return [hidden, toggle] as const;
}

export function DeckToolbar({
  settings,
  onChange,
  preview,
}: {
  settings: ViewSettings;
  onChange: (s: ViewSettings) => void;
  /** Card preview choice, right here as well as in Settings (wide screens only: phones open the card instead). */
  preview?: { value: PreviewMode; onChange: (v: PreviewMode) => void };
}) {
  return (
    <div className="flex items-center gap-x-1.5 text-sm sm:gap-x-3">
      <Select label="View" value={settings.view} options={VIEW_LABELS} onChange={(v) => onChange({ ...settings, view: v as ViewMode })} />
      <Select label="Group" value={settings.group} options={GROUP_LABELS} onChange={(v) => onChange({ ...settings, group: v as GroupBy })} />
      <Select label="Sort" value={settings.sort} options={SORT_LABELS} onChange={(v) => onChange({ ...settings, sort: v as SortBy })} />
      {preview && (
        <span className="hidden lg:contents">
          <Select label="Preview" value={preview.value} options={PREVIEW_LABELS} onChange={(v) => preview.onChange(v as PreviewMode)} />
        </span>
      )}
    </div>
  );
}

function Select({
  label,
  value,
  options,
  onChange,
}: {
  label: string;
  value: string;
  options: Record<string, string>;
  onChange: (v: string) => void;
}) {
  return (
    <label className="flex min-w-0 flex-1 items-center gap-1.5 sm:flex-none">
      <span className="sr-only opacity-75 xl:not-sr-only">{label}</span>
      <select
        value={value}
        aria-label={label}
        onChange={(e) => onChange(e.target.value)}
        className="min-h-10 w-full min-w-0 rounded-lg border border-foreground/20 bg-background px-1.5 sm:w-auto sm:px-2"
      >
        {Object.entries(options).map(([k, v]) => (
          <option key={k} value={k}>
            {v}
          </option>
        ))}
      </select>
    </label>
  );
}
