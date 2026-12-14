"use client";

import { type OwnedMark } from "./owned-badge";
import type { ViewMode } from "@/core/deck/grouping";
import type { DeckLine } from "@/core/deck/model";
import type { MyTag } from "@/core/tags/my-tags";
import { CardLine } from "./card-line";
import { GapTile, DropZone, ParentHeading, Heading, StackHeading, Tile, TileRemove, Stack } from "./deck-tiles";
import { dragProps } from "./deck-tiles";
import { gridStyle, stackStyle } from "@/core/layout/card-size";

/** A deck line plus what the views show about it. */
export type DeckItem = {
  line: DeckLine;
  warnings: string[];
  untagged: boolean;
  highlighted: boolean;
  /** Roles to name on the row (the group heading already names one in Group by Role). */
  roleNames: string[];
  /** My tags to show on the card (empty when "Show on cards" is off). */
  myTags: MyTag[];
  /** The category was set by hand (step 3f). */
  manual: boolean;
  /** Just added: flashes once so you can see where it landed. */
  fresh: boolean;
  /** Bulk edit (step 3g): undefined when not selecting, otherwise whether this card is selected. */
  selected?: boolean;
  /** Times this card was flagged as an underperformer in the playtester (6d). */
  flags: number;
  /** Counts toward the Tutors role (C1b): shows the blue Tutor label. */
  tutor: boolean;
  /** Locked in the Smart Cutter: never suggested as a cut. */
  locked?: boolean;
  /** Collection tracking (v2): copies you own (any printing, and the exact one shown) against copies in the deck. */
  owned?: OwnedMark;
  /** Mixed copies (v2): how many different printings the copies show, when more than one. */
  arts?: number;
  /** Card notes (V3): your private note on this card, if any. */
  note?: string;
};
export type ViewSection = {
  key: string;
  title: string;
  count: number;
  items: DeckItem[];
  /** Role subgroups (step 3e) carry the role they belong to; the role gets its own collapsible heading. */
  parent?: { key: string; title: string; count: number };
};

export type Props = {
  sections: ViewSection[];
  view: ViewMode;
  collapsed: Set<string>;
  readOnly: boolean;
  onToggle: (key: string) => void;
  /** Click or tap on a card. The event carries Shift/Ctrl for bulk selection (step 3g). */
  onOpen: (line: DeckLine, e?: React.MouseEvent) => void;
  onHover: (line: DeckLine) => void;
  onQuantity: (line: DeckLine, n: number) => void;
  /**
   * Group by Role on desktop (step 3f): drag a mainboard card onto a role group to put it there. Only set when
   * that's allowed; phones use the Category picker in the card sheet instead.
   */
  onCardDrop?: (card: { oracle_id: string; board: string }, sectionKey: string) => void;
  /** The left column is collapsed, so the cards take the room and grow. */
  roomy?: boolean;
  /** The card size slider's width for Visual grid and Stacks (M5b); null = the automatic sizes. */
  cardWidth?: number | null;
  /**
   * Design refresh (option E): Group by Role ends a role that is under its target with one tile that opens suggestions
   * for it. Returns how many cards the role is short, or 0.
   */
  shortBy?: (roleKey: string) => number;
  onSuggestRole?: (roleKey: string) => void;
};

/** The role a section belongs to: its parent role for subgroups (Ramp › Mana rock), else its own key. */
const roleKeyOf = (s: ViewSection) => s.parent?.key ?? s.key;

/** Keys of the last section of each role, where the suggestion tile goes. */
function lastOfRole(sections: ViewSection[]) {
  const last = new Map<string, string>();
  for (const s of sections) last.set(roleKeyOf(s), s.key);
  return new Set(last.values());
}

/**
 * Sections in screen order, with a role heading inserted before each role's first subgroup. Subgroups of a
 * collapsed role are left out.
 */
function withParents(sections: ViewSection[], collapsed: Set<string>) {
  const out: ({ type: "parent"; parent: NonNullable<ViewSection["parent"]> } | { type: "section"; section: ViewSection })[] = [];
  let last: string | undefined;
  for (const s of sections) {
    if (s.parent && s.parent.key !== last) out.push({ type: "parent", parent: s.parent });
    last = s.parent?.key;
    if (!(s.parent && collapsed.has(s.parent.key))) out.push({ type: "section", section: s });
  }
  return out;
}

/** Renders grouped cards as Text, a Visual grid, or Stacks. Every card is the tap target for its sheet. */
export function DeckView(props: Props) {
  const { sections, view } = props;
  if (view === "stacks") {
    // Archidekt's Stacks: big cards in columns of uneven height, groups flowing to fill each column.
    // Each subgroup is its own stack titled "Role › Subgroup".
    return (
      <div
        style={stackStyle(props.cardWidth ?? null)}
        className={`gap-x-4 ${props.cardWidth ? "" : props.roomy ? "[column-width:150px] sm:[column-width:190px] xl:[column-width:230px]" : "[column-width:150px] sm:[column-width:190px]"}`}
      >
        {sections.map((s) => (
          <DropZone key={s.key} sectionKey={s.key} onCardDrop={props.onCardDrop} className="mb-6 min-w-0 break-inside-avoid">
            <StackHeading section={s} {...props} />
            {!props.collapsed.has(s.key) && <Stack section={s} {...props} />}
          </DropZone>
        ))}
      </div>
    );
  }
  const blocks = withParents(sections, props.collapsed);
  const tileAfter = props.shortBy && props.onSuggestRole ? lastOfRole(sections) : new Set<string>();
  const gapOf = (sec: ViewSection) => (tileAfter.has(sec.key) ? (props.shortBy?.(roleKeyOf(sec)) ?? 0) : 0);
  const gapTitle = (sec: ViewSection) => sec.parent?.title ?? sec.title;
  if (view === "grid") {
    return (
      <div className="space-y-5">
        {blocks.map((b) =>
          b.type === "parent" ? (
            <DropZone key={`p:${b.parent.key}`} sectionKey={b.parent.key} onCardDrop={props.onCardDrop}>
              <ParentHeading parent={b.parent} {...props} />
            </DropZone>
          ) : (
            <DropZone
              key={b.section.key}
              sectionKey={b.section.key}
              onCardDrop={props.onCardDrop}
              // From md up the banner shows the commander's card, so its own row here would only repeat it (Dec 5, 2026 review).
              className={b.section.parent ? "pl-3" : b.section.key === "commander" ? "md:hidden" : ""}
            >
              <Heading section={b.section} {...props} sub={!!b.section.parent} />
              {!props.collapsed.has(b.section.key) && (
                <ul
                  style={gridStyle(props.cardWidth ?? null)}
                  className={`grid gap-2.5 ${props.cardWidth ? "" : `grid-cols-[repeat(auto-fill,minmax(150px,1fr))] ${props.roomy ? "xl:grid-cols-[repeat(auto-fill,minmax(190px,1fr))]" : ""}`}`}
                >
                  {b.section.items.map((it) => (
                    <li key={it.line.card.oracle_id} className="group relative">
                      <Tile
                        item={it}
                        onOpen={(e) => props.onOpen(it.line, e)}
                        onHover={() => props.onHover(it.line)}
                        drag={dragProps(it.line, !!props.onCardDrop)}
                      />
                      {!props.readOnly && it.selected === undefined && (
                        <TileRemove name={it.line.card.name} onRemove={() => props.onQuantity(it.line, 0)} />
                      )}
                    </li>
                  ))}
                  {gapOf(b.section) > 0 && (
                    <li>
                      <GapTile missing={gapOf(b.section)} title={gapTitle(b.section)} onPick={() => props.onSuggestRole?.(roleKeyOf(b.section))} />
                    </li>
                  )}
                </ul>
              )}
            </DropZone>
          ),
        )}
      </div>
    );
  }
  return (
    <div>
      {blocks.map((b) =>
        b.type === "parent" ? (
          <DropZone key={`p:${b.parent.key}`} sectionKey={b.parent.key} onCardDrop={props.onCardDrop} className="break-inside-avoid">
            <ParentHeading parent={b.parent} {...props} />
          </DropZone>
        ) : (
          <DropZone
            key={b.section.key}
            sectionKey={b.section.key}
            onCardDrop={props.onCardDrop}
            className={`mb-4 break-inside-avoid ${b.section.parent ? "pl-3" : ""}`}
          >
            <Heading section={b.section} {...props} sub={!!b.section.parent} />
            {!props.collapsed.has(b.section.key) && (
              <ul>
                {b.section.items.map((it) => (
                  <CardLine
                    key={it.line.card.oracle_id}
                    item={it}
                    readOnly={props.readOnly}
                    onOpen={(e) => props.onOpen(it.line, e)}
                    onHover={() => props.onHover(it.line)}
                    onQuantity={(n) => props.onQuantity(it.line, n)}
                    drag={dragProps(it.line, !!props.onCardDrop)}
                  />
                ))}
                {gapOf(b.section) > 0 && (
                  <li>
                    <button
                      type="button"
                      onClick={() => props.onSuggestRole?.(roleKeyOf(b.section))}
                      className="mt-1 flex min-h-11 w-full items-center gap-2 rounded-lg border border-dashed border-accent/60 px-3 text-left text-sm hover:bg-accent/10"
                    >
                      <span className="font-semibold text-amber-400">{gapOf(b.section)} more</span>
                      <span className="opacity-80">for {gapTitle(b.section)}</span>
                      <span className="ml-auto font-semibold text-accent">See suggestions</span>
                    </button>
                  </li>
                )}
              </ul>
            )}
          </DropZone>
        ),
      )}
    </div>
  );
}

