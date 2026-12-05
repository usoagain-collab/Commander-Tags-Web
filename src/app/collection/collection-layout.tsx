"use client";

// The collection's movable panels (refactor M5b): Summary, Binders and boxes, Filters and sort above the cards and
// a Card preview (hidden at first), each movable left, right, above, below or hidden, the same shell as the deck
// page. Saved per account in tag_view["layout:collection"]; the card size in tag_view["cardSize:collection"].
import { useMemo } from "react";
import { defaultLayout, isDefaultLayout, layoutPatch, readLayout, savedLayoutOf, type LayoutDefaults } from "@/core/layout/panels";
import { cardSizePatch, readCardSize } from "@/core/layout/card-size";
import type { CollectionItem } from "@/core/deck/collection-view";
import { money, Toolbar } from "./collection-parts";
import { LocationBar } from "./locations-ui";
import { CardSizeSlider } from "@/components/panel-layout/card-size-slider";
import type { ShellPanel } from "@/components/panel-layout/types";

export const COLLECTION_DEFAULTS: LayoutDefaults = {
  place: { summary: "top", binders: "top", filters: "top", preview: "hidden" },
  order: ["summary", "binders", "filters", "preview"],
  widths: { left: 260, right: 280 },
};

export function useCollectionLayout(tagView: Record<string, unknown>, updateTagView: (patch: Record<string, unknown>) => void) {
  const layout = useMemo(() => readLayout(savedLayoutOf(tagView, "collection"), COLLECTION_DEFAULTS), [tagView]);
  return {
    layout,
    setLayout: (l: typeof layout) => updateTagView(layoutPatch("collection", l)),
    resetLayout: () => updateTagView(layoutPatch("collection", defaultLayout(COLLECTION_DEFAULTS))),
    isDefault: isDefaultLayout(layout, COLLECTION_DEFAULTS),
    cardSize: (view: "grid" | "stacks") => readCardSize(tagView, "collection", view),
    setCardSize: (view: "grid" | "stacks", px: number | null) => updateTagView(cardSizePatch(tagView, "collection", view, px)),
  };
}

/** The card under the mouse, bigger, with its printing, copies and price. Click it for the card's sheet. */
export function CollectionPreview({ item, onOpen }: { item: CollectionItem | null; onOpen: (it: CollectionItem) => void }) {
  if (!item)
    return (
      <div className="flex aspect-[63/88] w-full max-w-[320px] items-center justify-center rounded-xl border border-dashed border-foreground/20 p-6 text-center text-sm opacity-60">
        Hover a card to see it here. Click a card for its printings and copies.
      </div>
    );
  return (
    <div className="max-w-[320px] space-y-2">
      <button type="button" onClick={() => onOpen(item)} title={`Open ${item.card.name}`} className={`block w-full ${item.foil ? "foil-sheen" : ""}`}>
        {item.image ? (
          <img src={item.image} alt={item.card.name} width={300} height={418} className="w-full rounded-[4.75%/3.5%] shadow-lg" />
        ) : (
          <span className="flex aspect-[63/88] items-center justify-center rounded-xl border p-4 text-center">{item.card.name}</span>
        )}
      </button>
      <p className="font-medium">{item.card.name}</p>
      <p className="flex justify-between gap-2 text-sm opacity-80">
        <span className="truncate">{item.label}</span>
        <span className="shrink-0 tabular-nums">
          {item.quantity} × {money(item.unitPrice)}
        </span>
      </p>
    </div>
  );
}

type Summary = { distinct: number; copies: number; value: number; unknownCopies: number; onUnknown: () => void };

/** The four panels, for the layout shell. The preview is for a mouse, so the phone column leaves it out. */
export function collectionPanels(p: {
  summary: Summary;
  binders: Omit<React.ComponentProps<typeof LocationBar>, "column"> | null;
  toolbar: Omit<React.ComponentProps<typeof Toolbar>, "extra">;
  size: React.ComponentProps<typeof CardSizeSlider> | null | false;
  preview: React.ComponentProps<typeof CollectionPreview>;
}): ShellPanel[] {
  const { summary: s } = p;
  return [
    {
      id: "summary",
      title: "Summary",
      strip: "full",
      render: () => (
        <div className="text-sm">
          <p className="opacity-85">
            {s.distinct} different cards · {s.copies} copies · about {money(s.value)}
          </p>
          {s.unknownCopies > 0 && (
            <button type="button" onClick={s.onUnknown} className="mt-1 min-h-9 text-left text-accent hover:underline">
              {s.unknownCopies} {s.unknownCopies === 1 ? "copy has" : "copies have"} no printing yet. Show them ›
            </button>
          )}
        </div>
      ),
    },
    ...(p.binders ? [{ id: "binders", title: "Binders and boxes", strip: "full" as const, render: ({ where }: { where: string }) => <LocationBar column={where === "side"} {...p.binders!} /> }] : []),
    {
      id: "filters",
      title: "Filters and sort",
      strip: "full",
      render: () => <Toolbar {...p.toolbar} extra={p.size ? <CardSizeSlider {...p.size} /> : null} />,
    },
    { id: "preview", title: "Card preview", render: () => <CollectionPreview {...p.preview} /> },
  ];
}
