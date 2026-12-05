import type { PanelStage } from "@/core/layout/panels";

/** Where a panel is being drawn: a side column, the wide strip above or below the cards, or the phone column. */
export type PanelWhere = "side" | "wide" | "narrow";

export type PanelContext = {
  where: PanelWhere;
  /** How much room a side column gives it (always "full" outside side columns). */
  stage: PanelStage;
  /** Widens the panel's side column so the whole panel shows (Edit › on a slim panel). */
  expand: () => void;
};

export type ShellPanel = {
  id: string;
  title: string;
  /** Has a slim version for narrow side columns (and a ‹ Collapse button when full). */
  slim?: boolean;
  /** Above or below the cards: the whole width, or half (two panels side by side). Half by default. */
  strip?: "full" | "half";
  render: (ctx: PanelContext) => React.ReactNode;
};

/** Screen width from which the side, top and bottom places are used; below it the page is one column. */
export type Breakpoint = "lg" | "xl";
