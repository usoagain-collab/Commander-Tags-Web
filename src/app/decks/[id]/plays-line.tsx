"use client";

// The "Plays" line under the deck name and its editor (v2, David, Nov 11, 2026). Logic in src/core/tags/plays.ts.
// The editor lives in plays-editor.tsx and loads only when opened.
import { prettyTag } from "@/core/tags/pretty";
import type { TagKey } from "@/core/tags/themes";

export type PlaysHeadline = { label: string; /** Read from the cards, not chosen by the builder. */ guessed: boolean };

/** The line itself. For the owner the whole line is one button that opens the editor. */
export function PlaysLine({
  archetype,
  text,
  tags,
  onEdit,
}: {
  archetype: PlaysHeadline | null;
  text: string | null;
  tags: { key: TagKey; label: string }[];
  /** Owner only. */
  onEdit?: () => void;
}) {
  if (!archetype && !text && !tags.length && !onEdit) return null;
  const body = (
    <>
      {archetype && (
        <span
          title={archetype.guessed ? "Guessed from the cards. Tap to set it yourself." : undefined}
          className={`mr-2 inline-flex items-center rounded-md border px-2 py-0.5 font-semibold ${archetype.guessed ? "border-foreground/25 bg-background/50" : "border-accent/60 bg-background/60 text-accent"}`}
        >
          {archetype.label}
        </span>
      )}
      {text && <span className="mr-2 italic">“{text}”</span>}
      {tags.length > 0 && (
        <span>
          <span className="opacity-75">Plays: </span>
          {tags.map((t) => prettyTag(t.label)).join(" · ")}
        </span>
      )}
      {!archetype && !text && !tags.length && <span className="opacity-75">What does this deck play?</span>}
      {onEdit && (
        <span aria-hidden className="ml-2 opacity-60 group-hover:opacity-100">
          ✎
        </span>
      )}
    </>
  );
  const cls = "mt-2 text-sm [text-shadow:0_1px_8px_var(--art-shadow)]";
  return onEdit ? (
    <button type="button" onClick={onEdit} title="Change what this deck plays" className={`${cls} group -ml-1 block min-h-9 rounded-lg px-1 text-left hover:bg-background/40`}>
      {body}
    </button>
  ) : (
    <p className={cls}>{body}</p>
  );
}
