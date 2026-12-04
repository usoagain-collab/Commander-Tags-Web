"use client";

import { TrendChip } from "@/components/store-prices";
import { ManaCost } from "@/components/mana-cost";
import { OwnedBadge } from "./owned-badge";
import type { DeckItem } from "./deck-views";
import { MyTagChips } from "./my-tags-ui";
import { roleColor } from "@/core/tags/pretty";
import { TutorChip } from "./tutor-label";
import { shortNote } from "@/core/deck/card-notes";
import { Check } from "@/components/icons/check";
import { Flag } from "@/components/icons/flag";
import { Gem } from "@/components/icons/gem";
import { Lock } from "@/components/icons/lock";
import { Pencil } from "@/components/icons/pencil";
import { TriangleAlert } from "@/components/icons/triangle-alert";
import { X } from "@/components/icons/x";

type Props = {
  item: DeckItem;
  readOnly: boolean;
  onOpen: (e: React.MouseEvent) => void;
  onHover: () => void;
  onQuantity: (n: number) => void;
  /** Drag-to-category handlers (Group by Role on desktop), or nothing. */
  drag?: React.HTMLAttributes<HTMLLIElement>;
};

/** One card in Text view. The row opens the card sheet; quick −/+/✕ show next to the name on hover (mouse screens). */
export function CardLine({ item, readOnly, onOpen, onHover, onQuantity, drag }: Props) {
  const { line, warnings, untagged, highlighted, myTags, manual, selected, flags, fresh, tutor } = item;
  // The Tutor chip names that role already.
  const roleNames = tutor ? item.roleNames.filter((r) => r !== "Tutors") : item.roleNames;
  const selecting = selected !== undefined;
  const { card, board, quantity } = line;
  const multi = card.max_copies > 1 && (board === "main" || board === "maybe");

  return (
    <li
      data-preview-card
      {...drag}
      onMouseEnter={onHover}
      className={`group flex items-center gap-2 rounded px-1.5 text-[15px] ${fresh ? "fresh" : ""} ${
        selected ? "bg-blue-500/15 ring-1 ring-blue-500/60" : highlighted ? "bg-amber-400/20 ring-1 ring-amber-500/60" : "hover:bg-foreground/5"
      }`}
    >
      {selecting && (
        <span
          aria-hidden
          className={`flex h-5 w-5 shrink-0 items-center justify-center rounded border-2 text-xs font-bold ${
            selected ? "border-blue-500 bg-blue-500 text-white" : "border-foreground/40"
          }`}
        >
          {selected && <Check size={12} strokeWidth={3} />}
        </span>
      )}
      <span className="w-6 shrink-0 text-right tabular-nums opacity-70">{quantity}</span>
      {/* The name comes first and wins the room; badges shorten or hide instead (full text in their tooltips). */}
      <button
        type="button"
        onClick={onOpen}
        onFocus={onHover}
        aria-pressed={selected}
        className="flex min-h-9 min-w-0 items-center text-left"
        title={`Open ${card.name}`}
      >
        <span className="truncate">{card.name}</span>
      </button>

      {/* Quick actions right after the name, for mouse users. On phones everything lives in the card sheet instead (bigger targets). */}
      {!readOnly && !selecting && (
        <span className="hidden shrink-0 gap-1 opacity-0 transition-opacity group-hover:opacity-100 group-focus-within:opacity-100 [@media(hover:hover)]:sm:flex">
          {multi && (
            <>
              <QuickButton label={`One fewer ${card.name}`} onClick={() => onQuantity(quantity - 1)}>
                −
              </QuickButton>
              <QuickButton label={`One more ${card.name}`} onClick={() => onQuantity(quantity + 1)}>
                +
              </QuickButton>
            </>
          )}
          <QuickButton label={`Remove ${card.name}`} onClick={() => onQuantity(0)} danger>
            <X size={14} />
          </QuickButton>
        </span>
      )}

      {/* The rest of the row opens the card too (the name button above is the keyboard stop). */}
      <button
        type="button"
        tabIndex={-1}
        onClick={onOpen}
        className="flex min-h-9 min-w-0 flex-1 items-center gap-2 overflow-hidden text-left"
        title={`Open ${card.name}`}
      >
        {line.printing?.foil && (
          <span title="Foil" className="shrink-0 rounded bg-accent/15 px-1.5 py-0.5 text-xs text-accent">
            <Gem size={12} aria-hidden className="inline-block shrink-0 align-[-2px]" /><span className="hidden sm:inline"> Foil</span>
          </span>
        )}
        {warnings.length > 0 && (
          <span
            title={warnings.join(" · ")}
            className="min-w-0 truncate rounded bg-amber-500/15 px-1.5 py-0.5 text-xs text-amber-700 dark:text-amber-400"
          >
            <TriangleAlert size={12} aria-hidden className="inline-block shrink-0 align-[-2px]" /><span className="hidden sm:inline"> {shortWarning(warnings[0])}</span>
          </span>
        )}
        {flags > 0 && (
          <span title={`Flagged as an underperformer ${flags}× in playtests`} className="shrink-0 rounded bg-rose-600/15 px-1.5 py-0.5 text-xs text-rose-700 dark:text-rose-300">
            <Flag size={12} aria-hidden className="inline-block shrink-0 align-[-2px]" /> {flags}
          </span>
        )}
        {tutor && <TutorChip />}
        {item.owned && <OwnedBadge owned={item.owned} chip />}
        {item.note && (
          <span title={`Note: ${item.note}`} className="max-w-40 shrink truncate rounded bg-foreground/10 px-1.5 py-0.5 text-xs opacity-80">
            <Pencil size={12} aria-hidden className="inline-block shrink-0 align-[-2px]" /><span className="hidden lg:inline"> {shortNote(item.note, 30)}</span>
          </span>
        )}
        {item.locked && (
          <span title="Locked: the Smart Cutter never suggests cutting it" className="shrink-0 text-xs">
            <Lock size={13} aria-label="Locked" className="inline-block align-[-2px]" />
          </span>
        )}
        {untagged && (
          <span title="Scryfall's Tagger has no tags for this card yet" className="shrink-0 rounded bg-foreground/10 px-1.5 py-0.5 text-xs opacity-70">
            untagged
          </span>
        )}
        {roleNames.length > 0 && (
          <span title={`Fills ${roleNames.join(", ")}`} className="flex min-w-0 items-center gap-2 overflow-hidden text-[13px] opacity-85">
            {roleNames.slice(0, 2).map((r) => (
              <span key={r} className="flex items-center gap-1 whitespace-nowrap">
                <span aria-hidden className="h-2 w-2 shrink-0 rounded-full" style={{ background: roleColor(r) }} />
                <span className="hidden lg:inline">{r}</span>
              </span>
            ))}
          </span>
        )}
        {manual && (
          <span title="Category set by you (open the card to change it)" className="shrink-0 text-xs opacity-60">
            <Pencil size={12} aria-hidden className="inline-block shrink-0 align-[-2px]" />
          </span>
        )}
        <MyTagChips tags={myTags} className="hidden sm:flex" />
      </button>
      <ManaCost cost={card.mana_cost} />
      <span className="hidden w-14 shrink-0 text-right text-[13px] tabular-nums opacity-80 sm:inline">
        {card.price_usd != null ? `$${Number(card.price_usd).toFixed(2)}` : "–"} <TrendChip trend={card.price_trend} />
      </span>
    </li>
  );
}

function QuickButton({
  label,
  onClick,
  danger,
  children,
}: {
  label: string;
  onClick: () => void;
  danger?: boolean;
  children: React.ReactNode;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      title={label}
      aria-label={label}
      className={`h-7 min-w-7 rounded border border-foreground/15 px-1.5 text-xs hover:bg-foreground/10 ${
        danger ? "text-red-400" : ""
      }`}
    >
      {children}
    </button>
  );
}

/** "Above bracket 2: Game Changer" -> "Game Changer" for the row badge; the tooltip keeps the whole text. */
function shortWarning(w: string) {
  const i = w.indexOf(": ");
  return i > 0 ? w.slice(i + 2) : w;
}
