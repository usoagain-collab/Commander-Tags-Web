"use client";

// Role profile pieces: the info tip and Add a role (split from role-profile.tsx, refactor M5a).
import { useEffect, useRef, useState } from "react";
import { AnchoredPopover, useAnchoredPopover } from "@/components/anchored-popover";
import { browserApi } from "@/api/browser";
import { rankTags } from "@/core/search/query";
import { roleNameFromLabel, type CustomRole } from "@/core/tags/role-settings";
import type { ResolvedRole } from "@/core/tags/roles";
import type { TagTree } from "@/core/tags/tree";

/** "a", "a or b", "a, b or c" */
export const orList = (items: string[]) => (items.length < 2 ? items.join("") : `${items.slice(0, -1).join(", ")} or ${items.at(-1)}`);

/**
 * The ⓘ next to a role: what it counts and which tags it uses. Hover on desktop; tap on a phone (there's no
 * hover there). The tap area is 32px even though the icon is small (CLAUDE.md: Mobile matters). The text is an
 * AnchoredPopover so the scrolling role column can't clip it.
 */
export function InfoTip({ role, tree }: { role: ResolvedRole; tree: TagTree | null }) {
  const button = useRef<HTMLButtonElement>(null);
  const { pos, open, show, hide } = useAnchoredPopover(256, 180);
  const id = `role-info-${role.key}`;
  const label = (s: string) => tree?.label(s) ?? s;

  const roots = (role.slugs ?? []).filter((s) => tree?.has(s) ?? true);
  const subtags = role.tagSet ? [...role.tagSet].filter((s) => !roots.includes(s)) : [];
  const examples = tree
    ? [...subtags].sort((a, b) => (tree.info(b)?.size ?? 0) - (tree.info(a)?.size ?? 0)).slice(0, 4).map(label)
    : [];
  const about = role.about ?? (role.custom ? `A role you made from the ${label(roots[0] ?? "")} tag.` : "");

  return (
    <>
      <button
        ref={button}
        type="button"
        aria-label={`How ${role.name} is counted`}
        aria-expanded={open}
        aria-controls={id}
        onPointerEnter={(e) => e.pointerType === "mouse" && show(button.current)}
        onPointerLeave={(e) => e.pointerType === "mouse" && hide()}
        onClick={() => (open ? hide() : show(button.current))}
        onBlur={hide}
        onKeyDown={(e) => e.key === "Escape" && hide()}
        className="flex h-8 w-8 shrink-0 items-center justify-center"
      >
        <span
          aria-hidden
          className="flex h-4 w-4 items-center justify-center rounded-full border border-foreground/60 text-[11px] font-semibold italic leading-none"
        >
          i
        </span>
      </button>
      <AnchoredPopover pos={pos} id={id}>
        {about && <span className="block">{about}</span>}
        {!role.land && roots.length > 0 && (
          <span className="mt-2 block opacity-80">
            Counts cards tagged <strong>{orList(roots.map(label))}</strong> on Scryfall Tagger
            {subtags.length > 0 && (
              <>
                , plus the {subtags.length} tag{subtags.length === 1 ? "" : "s"} under {roots.length === 1 ? "it" : "them"}
                {examples.length > 0 && <> (such as {examples.join(", ")})</>}
              </>
            )}
            .
          </span>
        )}
        {role.exclude && (
          <span className="mt-2 block opacity-80">
            Cards that are also {role.exclude === "wipes" ? "board wipes" : role.exclude} don&apos;t count here.
          </span>
        )}
      </AnchoredPopover>
    </>
  );
}

export type Tag = { slug: string; label: string; size: number; description: string | null };

/** Pick any oracle tag, name the role, set a target: e.g. "Sac outlets: 6" (spec). */
export function AddRole({ existing, onAdd, onCancel }: { existing: string[]; onAdd: (r: CustomRole) => void; onCancel: () => void }) {
  const api = browserApi();
  const [text, setText] = useState("");
  const [tags, setTags] = useState<Tag[]>([]);
  const [picked, setPicked] = useState<Tag | null>(null);
  const [name, setName] = useState("");
  const [target, setTarget] = useState(5);
  const latest = useRef(0);

  useEffect(() => {
    const q = text.trim().toLowerCase().replace(/\s+/g, "-");
    if (picked || q.length < 2) {
      setTags([]);
      return;
    }
    const id = ++latest.current;
    const timer = setTimeout(async () => {
      const { data } = await api.tags.search("oracle", q.replace(/[^a-z0-9-]/g, ""));
      if (id === latest.current) setTags(rankTags((data ?? []) as Tag[], q).slice(0, 8));
    }, 120);
    return () => clearTimeout(timer);
  }, [text, picked, api]);

  const duplicate = picked ? existing.includes(`c:${picked.slug}`) : false;

  return (
    <div className="space-y-2 rounded-md border border-foreground/15 p-2 text-sm">
      {!picked ? (
        <>
          <input
            autoFocus
            value={text}
            onChange={(e) => setText(e.target.value)}
            placeholder="Search tags, e.g. sacrifice outlet"
            aria-label="Search tags for the new role"
            className="min-h-9 w-full rounded border border-foreground/20 bg-transparent px-2"
          />
          {tags.length > 0 && (
            <ul className="max-h-56 overflow-auto">
              {tags.map((t) => (
                <li key={t.slug}>
                  <button
                    type="button"
                    onClick={() => {
                      setPicked(t);
                      setName(roleNameFromLabel(t.label));
                    }}
                    title={t.description ?? undefined}
                    className="flex min-h-9 w-full items-center justify-between gap-2 rounded px-2 text-left hover:bg-foreground/10"
                  >
                    <span className="truncate font-mono text-xs">{t.slug}</span>
                    <span className="shrink-0 text-xs opacity-60">{t.size.toLocaleString()}</span>
                  </button>
                </li>
              ))}
            </ul>
          )}
        </>
      ) : (
        <>
          <p className="text-xs opacity-70">
            Tag: <span className="font-mono">{picked.slug}</span> and everything under it{" "}
            <button type="button" onClick={() => setPicked(null)} className="underline">
              change
            </button>
          </p>
          <label className="block">
            <span className="text-xs opacity-70">Role name</span>
            <input
              value={name}
              onChange={(e) => setName(e.target.value)}
              maxLength={40}
              className="min-h-9 w-full rounded border border-foreground/20 bg-transparent px-2"
            />
          </label>
          <label className="flex items-center gap-2">
            <span className="text-xs opacity-70">Target</span>
            <input
              type="number"
              min={0}
              max={99}
              value={target}
              onChange={(e) => setTarget(Math.max(0, Math.min(99, Number(e.target.value) || 0)))}
              className="min-h-9 w-20 rounded border border-foreground/20 bg-transparent px-2"
            />
          </label>
          {duplicate && <p className="text-xs text-amber-700 dark:text-amber-400">This deck already has a role for that tag.</p>}
        </>
      )}
      <div className="flex gap-2">
        <button
          type="button"
          disabled={!picked || duplicate || !name.trim()}
          onClick={() => picked && onAdd({ slug: picked.slug, name: name.trim(), target })}
          className="min-h-9 flex-1 rounded bg-accent text-accent-ink disabled:opacity-40"
        >
          Add role
        </button>
        <button type="button" onClick={onCancel} className="min-h-9 px-3 opacity-70">
          Cancel
        </button>
      </div>
    </div>
  );
}
