"use client";

import { useState } from "react";
import { roleTone, statusText, type CustomRole, type RoleTone } from "@/core/tags/role-settings";
import type { ResolvedRole } from "@/core/tags/roles";
import type { TagTree } from "@/core/tags/tree";
import { roleColor } from "@/core/tags/pretty";
import { Check } from "@/components/icons/check";
import { DnaIcon } from "@/components/icons/dna";
import { Mountain } from "@/components/icons/mountain";
import { X } from "@/components/icons/x";
import { useDragReorder } from "@/lib/ui/use-drag-reorder";
import { InfoTip, AddRole } from "./role-parts";

type Props = {
  roles: ResolvedRole[];
  tree: TagTree | null;
  counts: Record<string, number>;
  readOnly: boolean;
  highlight: string | null;
  saveError: string | null;
  onTarget: (key: string, target: number) => void;
  onHighlight: (key: string) => void;
  /** Phase 4: open suggestions for this role. */
  onSuggest?: (key: string) => void;
  onAddCustom: (role: CustomRole) => void;
  onRemoveCustom: (key: string) => void;
  onSaveDefaults: () => Promise<string>;
  /** Auto build land base (v2): shown on the Lands row while it's under target. */
  onBuildLands?: () => void;
  buildLandsAbout?: string;
  onResetDefaults: () => void;
  /** Roles left out of the profile and the deck's groups; listed only while adjusting. */
  hiddenRoles: { key: string; name: string }[];
  onHideRole: (key: string, hidden: boolean) => void;
  /** Hidden when the profile sits inside a section that already has the title (narrow screens). */
  hideTitle?: boolean;
  /** Edit targets mode (shared with Top tags): sliders, hiding, and dragging rows into your own order. */
  editing: boolean;
  onEditing: (on: boolean) => void;
  onReorder: (keys: string[]) => void;
  onResetOrder: () => void;
};

const TEXT: Record<RoleTone, string> = {
  under: "text-amber-700 dark:text-amber-400",
  met: "text-green-700 dark:text-green-400",
  over: "opacity-75",
  warn: "text-amber-700 dark:text-amber-400",
};

/**
 * A role's "27/10" in the compact views (rail, phone strip): amber when short or too many lands, green on target,
 * grey when over (David, Dec 5, 2026: over-target counts read as "good" in green).
 */
export function RoleCount({ roleKey, count, target, className = "" }: { roleKey: string; count: number; target: number; className?: string }) {
  const tone = roleTone(roleKey, count, target);
  return (
    <span className={`tabular-nums ${TEXT[tone]} ${className}`} title={tone === "over" || tone === "warn" ? `${count - target} over target` : undefined}>
      {count}/{target}
      {(tone === "over" || tone === "warn") && <span className="text-[11px]"> +{count - target}</span>}
    </span>
  );
}

/**
 * One bar per role: count against target, green when met, amber when under, grey when over (spec).
 * Sliders set the targets; clicking a role's name highlights its cards in the deck.
 */
export function RoleProfile(props: Props) {
  const { roles, counts, readOnly } = props;
  const [adding, setAdding] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  // Sliders and dragging stay out of the way until asked for, so a stray drag never moves anything.
  const adjust = props.editing && !readOnly;
  const reorder = useDragReorder("role", roles.map((r) => r.key), props.onReorder, adjust);

  return (
    // While editing, an accent frame and an accent Done (top and bottom) say so, so nobody forgets the mode is on.
    <div className={`space-y-3 ${adjust ? "-m-2 rounded-lg p-2 ring-1 ring-accent/70" : ""}`} data-tour="roles">
      {(!props.hideTitle || !readOnly) && (
        <div className="flex items-baseline justify-between gap-2">
          {!props.hideTitle ? <h2 className="display text-lg">What this deck needs</h2> : <span />}
          {!readOnly && (
            <button
              type="button"
              onClick={() => props.onEditing(!adjust)}
              aria-expanded={adjust}
              title="Change targets, hide roles, and drag roles and top tags into your own order"
              className={adjust ? "btn-accent min-h-8 shrink-0 rounded-md px-3 text-[13px]" : "min-h-8 shrink-0 text-[13px] underline opacity-80 hover:opacity-100"}
            >
              {adjust ? "Done editing" : "Edit targets"}
            </button>
          )}
        </div>
      )}
      {adjust && <p className="text-xs text-accent">Editing targets. Drag a role or a top tag to move it; your order is used in all your decks.</p>}
      {roles.length === 0 && <p className="text-sm opacity-60">Loading roles…</p>}
      <ul className="space-y-3">
        {roles.map((r) => {
          const count = counts[r.key] ?? 0;
          const status = roleTone(r.key, count, r.target);
          const max = r.land ? 50 : 30; // David, Oct 19, 2026
          const active = props.highlight === `role:${r.key}`;
          return (
            <li key={r.key} {...reorder.rowProps(r.key)} className={`relative rounded ${reorder.dragging === r.key ? "bg-foreground/10 ring-1 ring-accent" : ""}`}>
              <div className="flex items-center justify-between gap-2 text-sm">
                <span className="flex min-w-0 items-center gap-0.5">
                  <span aria-hidden className="mr-1 h-2.5 w-2.5 shrink-0 rounded-full" style={{ background: roleColor(r.name) }} />
                  <button
                    type="button"
                    onClick={() => props.onHighlight(r.key)}
                    aria-pressed={active}
                    title="Highlight the cards that fill this role"
                    className={`min-h-8 truncate text-left font-medium hover:underline ${active ? "underline decoration-amber-500 decoration-2" : ""}`}
                  >
                    {r.name}
                  </button>
                  <InfoTip role={r} tree={props.tree} />
                </span>
                <span className="flex shrink-0 items-center gap-1 tabular-nums">
                  {r.land && props.onBuildLands && count < r.target && (
                    <button
                      type="button"
                      onClick={props.onBuildLands}
                      title={props.buildLandsAbout}
                      className="flex min-h-8 items-center rounded px-1.5 text-[13px] opacity-85 hover:bg-foreground/10 hover:text-accent hover:opacity-100"
                    >
                      <Mountain size={14} aria-hidden className="mr-1" />
                      Auto build
                    </button>
                  )}
                  {props.onSuggest && (
                    <button
                      type="button"
                      onClick={() => props.onSuggest!(r.key)}
                      aria-label={`Suggest cards for ${r.name}`}
                      title={`Suggest cards for ${r.name}`}
                      className="flex min-h-8 items-center rounded px-1.5 text-[13px] opacity-85 hover:bg-foreground/10 hover:text-accent hover:opacity-100"
                    >
                      <DnaIcon size={14} className="mr-1" />
                      Suggest
                    </button>
                  )}
                </span>
              </div>
              <div className="h-2 overflow-hidden rounded-full bg-foreground/10" aria-hidden>
                <div className="h-full rounded-full transition-[width] duration-300" style={{ width: `${Math.min(100, r.target ? (count / r.target) * 100 : 100)}%`, background: roleColor(r.name) }} />
              </div>
              <p className="mt-1 flex justify-between text-[13px] tabular-nums">
                <span>
                  {count} of {r.target}
                </span>
                <span className={TEXT[status]}>{status === "over" || status === "warn" ? `${count - r.target} over` : status === "met" ? <><Check size={13} aria-hidden className="inline-block align-[-2px]" /> on target</> : statusText(count, r.target)}</span>
              </p>
              {!readOnly && adjust && (
                <div className="mt-1 flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => props.onHideRole(r.key, true)}
                    aria-label={`Hide the ${r.name} role`}
                    title="Stop tracking this role in this deck. Bring it back from the list below."
                    className="order-last min-h-8 shrink-0 rounded border border-foreground/15 px-2 text-xs"
                  >
                    Hide
                  </button>
                  <input
                    type="range"
                    min={0}
                    max={Math.max(max, r.target)}
                    value={r.target}
                    onChange={(e) => props.onTarget(r.key, Number(e.target.value))}
                    aria-label={`${r.name} target`}
                    className="h-8 min-w-0 flex-1 accent-accent"
                  />
                  {r.custom && (
                    <button
                      type="button"
                      onClick={() => props.onRemoveCustom(r.key)}
                      aria-label={`Remove the ${r.name} role`}
                      title="Remove this role"
                      className="min-h-8 min-w-8 rounded border border-foreground/15 text-xs text-red-400"
                    >
                      <X size={14} aria-hidden className="mx-auto" />
                    </button>
                  )}
                </div>
              )}
              {r.missing.length > 0 && r.tagSet?.size === 0 && (
                <p className="text-xs text-amber-700 dark:text-amber-400">None of these tags exist on Scryfall: {r.missing.join(", ")}</p>
              )}
            </li>
          );
        })}
      </ul>

      {props.saveError && <p className="text-xs text-red-400">{props.saveError}</p>}

      {!readOnly && adjust && (
        <div className="space-y-2 border-t border-foreground/10 pt-3">
          {props.hiddenRoles.length > 0 && (
            <div>
              <h3 className="eyebrow mb-1">Hidden roles</h3>
              <ul className="space-y-1">
                {props.hiddenRoles.map((r) => (
                  <li key={r.key} className="flex items-center justify-between gap-2 text-sm">
                    <span className="truncate opacity-80">{r.name}</span>
                    <button type="button" onClick={() => props.onHideRole(r.key, false)} className="min-h-8 shrink-0 rounded border border-foreground/20 px-2 text-xs">
                      Show
                    </button>
                  </li>
                ))}
              </ul>
            </div>
          )}
          {adding ? (
            <AddRole
              existing={roles.map((r) => r.key)}
              onAdd={(role) => {
                props.onAddCustom(role);
                setAdding(false);
              }}
              onCancel={() => setAdding(false)}
            />
          ) : (
            <button type="button" onClick={() => setAdding(true)} className="min-h-9 w-full rounded-md border border-dashed border-foreground/25 text-sm">
              + Add a role from a tag
            </button>
          )}
          <div className="flex gap-2">
            <button
              type="button"
              onClick={async () => setMessage(await props.onSaveDefaults())}
              className="min-h-9 flex-1 rounded-md border border-foreground/20 text-xs"
              title="New decks will start with these targets and custom roles"
            >
              Save as my defaults
            </button>
            <button
              type="button"
              onClick={() => {
                props.onResetDefaults();
                setMessage("Reset to your defaults.");
              }}
              className="min-h-9 flex-1 rounded-md border border-foreground/20 text-xs"
            >
              Reset to defaults
            </button>
          </div>
          <button type="button" onClick={props.onResetOrder} className="min-h-9 w-full rounded-md border border-foreground/20 text-xs" title="Put roles and top tags back in the usual order">
            Reset the order
          </button>
          {message && (
            <p aria-live="polite" className="text-xs opacity-70">
              {message}
            </p>
          )}
          <button type="button" onClick={() => props.onEditing(false)} className="btn-accent min-h-9 w-full rounded-md text-sm">
            Done editing
          </button>
        </div>
      )}
    </div>
  );
}

/** The narrow left column: each role's count and bar, and the deck's top tags. Editing means expanding it. */
export function RoleRail({
  roles,
  counts,
  highlight,
  tags,
  onHighlightRole,
  onHighlightTag,
  onExpand,
  compact,
  readOnly,
}: {
  roles: ResolvedRole[];
  counts: Record<string, number>;
  highlight: string | null;
  tags: { key: string; label: string; count: number; value: string }[];
  onHighlightRole: (key: string) => void;
  onHighlightTag: (value: string) => void;
  onExpand: () => void;
  /** The narrowest size: only each role and its numbers. */
  compact?: boolean;
  /** Not your deck: the button only shows more, it doesn't edit. */
  readOnly?: boolean;
}) {
  return (
    <div className="space-y-4 text-[13px]">
      <button type="button" onClick={onExpand} className="btn w-full" title={readOnly ? "Show the full panel: what each role counts, and all top tags" : "Show the full panel to edit targets and tags"}>
        {readOnly ? "Show details" : "Edit targets"}
      </button>
      <ul className="space-y-1">
        {roles.map((r) => {
          const n = counts[r.key] ?? 0;
          return (
            <li key={r.key}>
              <button
                type="button"
                onClick={() => onHighlightRole(r.key)}
                aria-pressed={highlight === `role:${r.key}`}
                title={`Highlight the ${r.name} cards`}
                className={`block ${compact ? "min-h-8" : "min-h-10"} w-full rounded px-1 py-0.5 text-left hover:bg-foreground/5 ${highlight === `role:${r.key}` ? "bg-amber-400/20" : ""}`}
              >
                <span className="flex justify-between gap-1">
                  <span className={compact ? "min-w-0" : "truncate"}>{r.name}</span>
                  <RoleCount roleKey={r.key} count={n} target={r.target} className="shrink-0" />
                </span>
                {!compact && (
                  <span aria-hidden className="mt-1 block h-1 overflow-hidden rounded-full bg-foreground/10">
                    <span className="block h-full" style={{ width: `${Math.min(100, r.target ? (n / r.target) * 100 : 100)}%`, background: roleColor(r.name) }} />
                  </span>
                )}
              </button>
            </li>
          );
        })}
      </ul>
      {!compact && tags.length > 0 && (
        <div className="border-t border-foreground/10 pt-3">
          <h3 className="eyebrow mb-1">Top tags</h3>
          <ul>
            {tags.map((t) => (
              <li key={t.key}>
                <button
                  type="button"
                  onClick={() => onHighlightTag(t.value)}
                  aria-pressed={highlight === t.value}
                  title={`Highlight the cards tagged ${t.label}`}
                  className={`flex min-h-8 w-full items-center justify-between gap-1 rounded px-1 text-left hover:bg-foreground/5 ${highlight === t.value ? "bg-amber-400/20" : ""}`}
                >
                  <span className="truncate">{t.label}</span>
                  <span className="shrink-0 tabular-nums opacity-60">{t.count}</span>
                </button>
              </li>
            ))}
          </ul>
        </div>
      )}
    </div>
  );
}
