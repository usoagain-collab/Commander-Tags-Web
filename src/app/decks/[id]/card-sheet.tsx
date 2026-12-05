"use client";

import type { SplitPart } from "@/core/deck/splits";
import { useEffect, useRef, useState } from "react";
import { ManaCost } from "@/components/mana-cost";
import { ChevronLeft } from "@/components/icons/chevron-left";
import { ChevronRight } from "@/components/icons/chevron-right";
import { Gem } from "@/components/icons/gem";
import { Star } from "@/components/icons/star";
import { BOARD_LABELS, type Board, type DeckLine } from "@/core/deck/model";
import type { ResolvedRole } from "@/core/tags/roles";
import type { TagData } from "@/lib/tags/use-tag-data";
import { CommanderLegality, LegalityAndRulings, RulesText, useCardDetails } from "./card-details";
import { CardTags } from "./card-tags";
import { printingImage, printingPrice, type ChosenPrinting } from "@/core/deck/printing";
import { StorePriceList } from "@/components/store-prices";
import { PrintingPicker } from "./printing-picker";
import { TUTORS_KEY } from "@/core/tags/role-settings";
import { TutorBadge, TutorNote } from "./tutor-label";
import { WordingSearch } from "./wording-ui";
import { OtherDecks, ActionButton, SheetButton, ManaValueControl, MixedPrintings, CollectionControl } from "./card-sheet-parts";

export type Props = {
  deckId: string;
  line: DeckLine;
  index: number;
  total: number;
  warnings: string[];
  roleKeys: string[];
  roles: ResolvedRole[];
  tags: TagData;
  highlight: string | null;
  readOnly: boolean;
  onTag: (slug: string) => void;
  onMove: (to: Board) => void;
  onQuantity: (n: number) => void;
  onPrinting: (to: ChosenPrinting | null) => void;
  /** This deck has its own pick, rather than following your default. */
  pickedHere: boolean;
  myDefault: ChosenPrinting | null;
  onSetDefault: (to: ChosenPrinting | null) => void;
  onPrev: () => void;
  onNext: () => void;
  onClose: () => void;
  /** Playtest flags (6d): how often it was flagged, and a way to clear them. */
  flags?: number;
  onClearFlags?: () => void;
  /** Category picker and My tags (step 3f), shown above the card's roles and tags. */
  extra?: React.ReactNode;
  /** This card's art heads the deck page. */
  /** Wish list (v2): whether this card is on your list, and a toggle. Absent for signed-out viewers. */
  wish?: { on: boolean; onToggle: () => void };
  /**
   * Collection tracking (v2): copies you own of the printing shown (`exact`) and of the card in all (`total`), your
   * other printings, and a way to add or remove copies of the shown one. Absent for signed-out viewers.
   */
  collection?: { exact: number; total: number; shownLabel: string; others: { label: string; quantity: number }[]; onAdd: (delta: number) => void };
  /** Mixed copies (v2): printings for some of this row's copies. Only for rows with more than one copy. */
  mixed?: { parts: SplitPart[]; onChange: (parts: SplitPart[]) => void };
  isCover: boolean;
  /** Left out for a co-builder (V3): the deck image is the owner's to choose. */
  onCover?: (on: boolean) => void;
  /** Change mana cost (v2): the card's own mana value, this deck's override (null = none), and a setter. */
  manaValue?: { own: number; counted: number | null; onChange?: (value: number | null) => void };
  /** Search by wording (v2): opens the Search tab with a rules-text search, and what it is in words. */
  onSearchWording?: (query: string, label: string) => void;
  /**
   * Find cards (Nov 11, 2026): the sheet for a search result or suggestion, not a deck row. `context` names the list
   * Prev / Next step through, `status` says whether the deck already has it, `actions` are its add buttons.
   */
  candidate?: { context: string; status: string; actions: React.ReactNode };
  /** A signed-in viewer of someone else's deck: offers "Add to one of my decks…" on a read-only sheet. */
  addToMyDecks?: boolean;
};

/**
 * Opens when a card is tapped or clicked: the image first, then large buttons, then its roles and tags.
 * A bottom sheet on phones, a centered window on wider screens. Replaces small ⋯ menus on card images,
 * which are hard to hit on a phone (CLAUDE.md: Mobile matters).
 */
export function CardSheet(props: Props) {
  const { line, index, total, warnings, readOnly, onClose, onPrev, onNext } = props;
  const tutor = props.roleKeys.includes(TUTORS_KEY);
  const { card, board, quantity, printing } = line;
  const closeRef = useRef<HTMLButtonElement>(null);
  const rulesRef = useRef<HTMLDivElement>(null);
  const [panel, setPanel] = useState<"main" | "decks" | "printing" | "mixed">("main");
  const [copied, setCopied] = useState(false);
  const [face, setFace] = useState(0);
  const multi = card.max_copies > 1 && (board === "main" || board === "maybe");
  const { details, error, retry } = useCardDetails(card.oracle_id);
  // The faces in details are the default printing's; a chosen printing has its own back image on the CDN.
  const image = !details?.flippable
    ? card.image_normal
    : printing
      ? printingImage(printing.id, "normal", face ? "back" : "front")
      : details.faces[face]?.image;

  // Keyboard: Esc closes, arrow keys step through the deck. Lock page scroll while open.
  // Once per opening: the editor passes new callbacks on every render, and re-running this each time moved focus
  // and toggled the page scroll mid-selection, which broke highlighting rules text (David, Nov 21, 2026).
  const keys = useRef({ onClose, onPrev, onNext });
  keys.current = { onClose, onPrev, onNext };
  // Where a press started: a text selection dragged out past the dialog mustn't close it.
  const pressedBackdrop = useRef(false);
  useEffect(() => {
    closeRef.current?.focus();
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") keys.current.onClose();
      else if (e.key === "ArrowLeft") keys.current.onPrev();
      else if (e.key === "ArrowRight") keys.current.onNext();
    };
    window.addEventListener("keydown", onKey);
    const overflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      window.removeEventListener("keydown", onKey);
      document.body.style.overflow = overflow;
    };
  }, []);

  useEffect(() => {
    setPanel("main");
    setFace(0);
  }, [card.oracle_id, board]);

  async function copyName() {
    await navigator.clipboard.writeText(card.name);
    setCopied(true);
    setTimeout(() => setCopied(false), 1500);
  }

  return (
    <div
      className="fixed inset-0 z-50 flex items-end justify-center bg-black/70 backdrop-blur-[2px] sm:items-center sm:p-6"
      onPointerDown={(e) => (pressedBackdrop.current = e.target === e.currentTarget)}
      onClick={(e) => {
        if (e.target === e.currentTarget && pressedBackdrop.current) onClose();
      }}
      role="presentation"
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label={card.name}
        onClick={(e) => e.stopPropagation()}
        className="max-h-[92vh] w-full overflow-y-auto rounded-t-3xl border border-line bg-panel p-4 pt-2 shadow-2xl sm:max-w-5xl sm:rounded-3xl sm:p-8"
        style={{ paddingBottom: "max(1rem, env(safe-area-inset-bottom))" }}
      >
        {/* Design refresh (option E): a grab handle tells phone users this is a sheet they can close. */}
        <span aria-hidden className="mx-auto mb-2 block h-1.5 w-10 rounded-full bg-foreground/20 sm:hidden" />
        <div className="mb-4 flex items-center justify-between gap-2">
          <div className="flex gap-2">
            <SheetButton onClick={onPrev} label="Previous card (←)">
              <ChevronLeft size={16} aria-hidden />
              Prev
            </SheetButton>
            <SheetButton onClick={onNext} label="Next card (→)">
              Next
              <ChevronRight size={16} aria-hidden />
            </SheetButton>
            <span className="self-center text-xs opacity-60" title={props.candidate ? undefined : "Different cards in this deck (copies of a card, like basic lands, count once)"}>
              {props.candidate && `${props.candidate.context} `}
              {index + 1} of {total}
            </span>
          </div>
          <button
            ref={closeRef}
            onClick={onClose}
            aria-label="Close (Esc)"
            className="min-h-11 min-w-11 rounded-full border border-line px-4 text-sm hover:bg-foreground/5"
          >
            Close
          </button>
        </div>

        <div className="grid gap-6 sm:grid-cols-[minmax(0,320px)_1fr] sm:gap-8">
          <div className="mx-auto w-full max-w-[340px] space-y-2 sm:sticky sm:top-0 sm:self-start">
            {image ? (
              <div className="relative mx-auto w-fit sm:w-full">
                <img
                  key={image /* a new element, so the old art doesn't linger while the new image loads */}
                  src={image}
                  alt={details?.flippable ? details.faces[face].name : card.name}
                  width={300}
                  height={418}
                  className="mx-auto max-h-[38vh] w-auto rounded-[4.75%/3.5%] shadow-2xl shadow-black/50 sm:max-h-none sm:w-full"
                />
                {tutor && (
                  <span className="pointer-events-none absolute right-2 top-[7%]">
                    <TutorBadge />
                  </span>
                )}
              </div>
            ) : (
              <div className="flex aspect-[63/88] items-center justify-center rounded-xl border p-4 text-center">{card.name}</div>
            )}
            {details?.flippable && (
              <button
                type="button"
                onClick={() => setFace((f) => (f + 1) % details.faces.length)}
                className="min-h-11 w-full rounded-full border border-line text-sm hover:bg-foreground/5"
              >
                ⟲ Flip to {details.faces[(face + 1) % details.faces.length].name}
              </button>
            )}
          </div>

          <div className="min-w-0 space-y-4">
            <div>
              <div className="flex items-start justify-between gap-3">
                <h2 className="display text-3xl leading-tight sm:text-4xl">{card.name}</h2>
                <ManaCost cost={card.mana_cost} size={18} />
              </div>
              <p className="text-sm opacity-70">{card.type_line}</p>
              <p className="mt-1 text-sm">
                {props.candidate ? props.candidate.status : <>{quantity > 1 ? `${quantity} copies · ` : ""}{BOARD_LABELS[board]}</>}
                {card.price_usd != null && <> · ${Number(card.price_usd).toFixed(2)} each</>}
                {printing && printingPrice(printing) == null && card.price_usd != null && (
                  <span title="No price for this printing, so this is the card's cheapest price"> (est.)</span>
                )}
              </p>
              <div className="mt-2">
                <StorePriceList
                  tcg={printing ? printingPrice(printing) : (card.tcg_usd !== undefined ? card.tcg_usd : card.price_usd)}
                  stores={printing ? printing.stores : card.store_prices}
                  foil={!!printing?.foil}
                  exact={!!printing}
                  trend={card.price_trend}
                />
              </div>
              {printing && (
                <p className="mt-1 text-sm opacity-85">
                  {printing.set_name} ({printing.set.toUpperCase()}) #{printing.number}
                  {printing.foil && (
                    <span className="text-accent">
                      {" "}
                      · <Gem size={13} aria-hidden className="inline-block align-[-2px]" /> Foil
                    </span>
                  )}
                  {printing.id === props.myDefault?.id && (
                    <span>
                      {" "}
                      · <Star size={13} aria-hidden className="inline-block align-[-2px]" /> Your default
                    </span>
                  )}
                </p>
              )}
              <CommanderLegality details={details} />
              {!readOnly && !props.candidate && card.image_art_crop && props.onCover && (
                <button type="button" onClick={() => props.onCover?.(!props.isCover)} className="mt-1 block min-h-9 text-[13px] underline opacity-80 hover:opacity-100">
                  {props.isCover ? "✓ Deck image · Back to the commander's art" : "Use as deck image"}
                </button>
              )}
              {props.manaValue && (board === "main" || board === "commander" || props.manaValue.counted !== null) && (
                <ManaValueControl own={props.manaValue.own} counted={props.manaValue.counted} onChange={props.manaValue.onChange ?? (() => undefined)} readOnly={readOnly || !props.manaValue.onChange} />
              )}
              {props.wish && (
                <button
                  type="button"
                  onClick={props.wish.onToggle}
                  aria-pressed={props.wish.on}
                  className={`mt-1 inline-flex min-h-10 items-center gap-1.5 rounded-md border px-3 text-sm ${props.wish.on ? "border-accent text-accent" : "border-foreground/20"}`}
                >
                  {props.wish.on ? "♥ On your wish list" : "♡ Wish list"}
                </button>
              )}
              {props.collection && <CollectionControl card={card} {...props.collection} />}
              {tutor && <TutorNote />}
              {!!props.flags && (
                <p className="mt-1 flex flex-wrap items-center gap-2 text-sm text-rose-700 dark:text-rose-300">
                  ⚑ Flagged as an underperformer {props.flags}× in playtests
                  {!readOnly && props.onClearFlags && (
                    <button type="button" onClick={props.onClearFlags} className="min-h-9 rounded-md border border-foreground/20 px-2 text-xs text-foreground">
                      Clear
                    </button>
                  )}
                </p>
              )}
              {warnings.map((w) => (
                <p key={w} className="mt-1 text-sm text-amber-700 dark:text-amber-400">
                  ⚠ {w}
                </p>
              ))}
            </div>

            {!readOnly && panel === "main" && props.candidate && (
              <div className="grid grid-cols-2 gap-2">
                {props.candidate.actions}
                <ActionButton onClick={() => setPanel("decks")}>Add to another deck…</ActionButton>
                <ActionButton onClick={copyName}>{copied ? "Copied" : "Copy card name"}</ActionButton>
              </div>
            )}
            {!readOnly && panel === "main" && !props.candidate && (
              <div className="grid grid-cols-2 gap-2">
                {board !== "commander" && card.can_be_commander && (
                  <ActionButton onClick={() => props.onMove("commander")}>♛ Make commander</ActionButton>
                )}
                {board !== "main" && <ActionButton onClick={() => props.onMove("main")}>Move to mainboard</ActionButton>}
                {board !== "maybe" && <ActionButton onClick={() => props.onMove("maybe")}>Move to maybeboard</ActionButton>}
                {multi && (
                  <div className="col-span-2 flex items-center gap-2">
                    <ActionButton onClick={() => props.onQuantity(quantity - 1)} label="One fewer">
                      −
                    </ActionButton>
                    <span className="min-w-12 text-center text-lg tabular-nums">{quantity}</span>
                    <ActionButton onClick={() => props.onQuantity(quantity + 1)} label="One more">
                      +
                    </ActionButton>
                  </div>
                )}
                <ActionButton onClick={() => setPanel("printing")}>Printing &amp; foil…</ActionButton>
                {props.mixed && line.quantity > 1 && (
                  <ActionButton onClick={() => setPanel("mixed")}>
                    Mixed printings…{props.mixed.parts.length > 0 && ` (${props.mixed.parts.reduce((s, p) => s + p.quantity, 0)} set)`}
                  </ActionButton>
                )}
                <ActionButton onClick={() => setPanel("decks")}>Add to another deck…</ActionButton>
                <ActionButton onClick={copyName}>{copied ? "Copied" : "Copy card name"}</ActionButton>
                <ActionButton onClick={() => props.onQuantity(0)} danger>
                  Remove from deck
                </ActionButton>
              </div>
            )}
            {readOnly && props.addToMyDecks && panel === "main" && (
              <div className="grid grid-cols-2 gap-2">
                <ActionButton primary onClick={() => setPanel("decks")}>Add to one of my decks…</ActionButton>
                <ActionButton onClick={copyName}>{copied ? "Copied" : "Copy card name"}</ActionButton>
              </div>
            )}
            {(!readOnly || props.addToMyDecks) && panel === "decks" && (
              <OtherDecks deckId={props.deckId} line={line} onDone={() => setPanel("main")} />
            )}

            {!readOnly && panel === "mixed" && props.mixed && (
              <MixedPrintings
                card={card}
                quantity={line.quantity}
                base={printing ?? null}
                parts={props.mixed.parts}
                onChange={props.mixed.onChange}
                myDefault={props.myDefault}
                onSetDefault={props.onSetDefault}
                onDone={() => setPanel("main")}
              />
            )}
            {!readOnly && panel === "printing" && (
              <PrintingPicker
                card={card}
                printing={printing ?? null}
                pickedHere={props.pickedHere}
                myDefault={props.myDefault}
                onPick={props.onPrinting}
                onSetDefault={props.onSetDefault}
                onDone={() => setPanel("main")}
              />
            )}

            <div ref={rulesRef}>
              <RulesText details={details} error={error} onRetry={retry} />
            </div>
            {props.onSearchWording && <WordingSearch rulesRef={rulesRef} card={card} details={details} onSearch={props.onSearchWording} />}

            {props.extra}

            <CardTags
              card={card}
              roleKeys={props.roleKeys}
              roles={props.roles}
              tags={props.tags}
              highlight={props.highlight}
              onTag={props.onTag}
            />

            <LegalityAndRulings details={details} />

            <a
              href={details?.scryfallUri ?? `https://scryfall.com/search?q=${encodeURIComponent(`!"${card.name}"`)}`}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-block text-xs underline opacity-70"
            >
              View on Scryfall
            </a>
          </div>
        </div>
      </div>
    </div>
  );
}
