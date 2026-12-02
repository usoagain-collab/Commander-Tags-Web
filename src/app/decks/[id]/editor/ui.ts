"use client";

// What the editor shows right now (refactor M5a): the open panel, the card sheet, the hovered card, the highlight,
// selection, the left column's width and the remembered view settings. Nothing here changes the deck.
import { useCallback, useEffect, useRef, useState } from "react";
import type { Board, CardSummary } from "@/core/deck/model";
import { readViewSettings, type ViewSettings } from "@/core/deck/grouping";
import { readThemeSettings } from "@/core/tags/themes";
import { railStage, railWidthOf, readPreviewMode, type RailStage } from "@/lib/tags/layout-prefs";
import type { SuggestSource } from "../suggest-panel";
import type { FindTab } from "../find-cards";
import { useHiddenTags, useTagViewPrefs } from "../deck-toolbar";
import type { QuickAddHandle } from "../quick-add";
import type { Visibility } from "./types";

export type PanelName =
  | "search"
  | "import"
  | "export"
  | "history"
  | "stats"
  | "suggest"
  | "bracket"
  | "share"
  | "cutter"
  | "lands"
  | "spin"
  | "compare"
  | "similar"
  | "packages"
  | "games"
  | "suggestions"
  | "cobuild"
  | "scan";

export type UiInput = {
  readOnly: boolean;
  savedTagView: Record<string, unknown>;
  hiddenTags: string[];
  userId: string | null;
  visibility: Visibility;
};

export function useEditorUi(p: UiInput) {
  const [preview, setPreview] = useState<CardSummary | null>(null);
  const [previewSide, setPreviewSide] = useState<"left" | "right">("right");
  // Beside mode: where the preview goes, next to the hovered card.
  const [previewAt, setPreviewAt] = useState<{ left: number; top: number } | null>(null);
  const [sheet, setSheet] = useState<{ oracle_id: string; board: Board } | null>(null);
  const [highlight, setHighlight] = useState<string | null>(null);
  const toggleHighlight = useCallback((slug: string) => setHighlight((h) => (h === slug ? null : slug)), []);
  const [collapsed, setCollapsed] = useState<Set<string>>(new Set());
  // Bulk edit (step 3g): select mode, the selected rows (entry keys), and where a Shift-click range starts.
  const [selecting, setSelecting] = useState(false);
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const anchor = useRef<string | null>(null);
  const stopSelecting = useCallback(() => {
    setSelecting(false);
    setSelected(new Set());
    anchor.current = null;
  }, []);
  // Remembered per user: View / Group / Sort and the top-tags switches (one writer), plus hidden tags.
  // A friend opening a shared deck sees the cards first, whatever they last used themselves.
  const [prefs, updatePrefs] = useTagViewPrefs(p.readOnly ? { ...p.savedTagView, view: "grid" } : p.savedTagView, p.userId);
  // Welcome tour (V3): once, on a signed-in builder's own deck that has its commander; the menu can show it again.
  const [touring, setTouring] = useState(false);
  const endTour = useCallback(() => {
    setTouring(false);
    updatePrefs({ tourSeen: true });
  }, [updatePrefs]);
  const view = readViewSettings(prefs);
  const setView = (v: ViewSettings) => updatePrefs(v);
  // The left column: dragging changes the width directly (no re-render of the deck); the stage only when it crosses a size.
  const editorGrid = useRef<HTMLDivElement>(null);
  const railWidth = railWidthOf(prefs);
  const [dragStage, setDragStage] = useState<RailStage | null>(null);
  const stage = dragStage ?? railStage(railWidth);
  const dragRail = (px: number) => {
    editorGrid.current?.style.setProperty("--rail", `${px}px`);
    setDragStage(railStage(px));
  };
  const setRail = (px: number) => {
    editorGrid.current?.style.setProperty("--rail", `${px}px`);
    setDragStage(null);
    updatePrefs({ railWidth: px });
  };
  const previewMode = readPreviewMode(prefs);
  // The floating preview sits on the side away from the mouse (or, beside, right next to the hovered card).
  const floating = previewMode === "float" || previewMode === "beside";
  const themeSettings = readThemeSettings(prefs);
  const [hidden, toggleHidden] = useHiddenTags(p.hiddenTags, p.userId);
  const quickAdd = useRef<QuickAddHandle>(null);
  // Narrow screens: the role profile, top tags and My tags fold behind one row of tabs, so the deck comes first.
  const [fold, setFold] = useState<"roles" | "tags" | "mine" | null>(null);

  // What the Search tab opens with (quick add's "See all results", a phrase chip, an angle). `n` restarts it.
  const [searchSeed, setSearchSeed] = useState<{ text: string; label?: string; n: number } | undefined>(undefined);
  // Find cards (Nov 11, 2026): a search result or suggestion open in the card sheet, and the list it steps through.
  const [found, setFound] = useState<{ list: CardSummary[]; index: number; from: FindTab } | null>(null);
  // The Suggested tab stays mounted once shown, so switching tabs doesn't ask the database again.
  const [suggestShown, setSuggestShown] = useState(false);
  const [suggestFor, setSuggestFor] = useState<SuggestSource | null>(null);
  const [panel, setPanel] = useState<PanelName | null>(null);
  const closePanel = useCallback(() => setPanel(null), []);
  // Scan cards into this deck (Nov 30, 2026). `?scan=1` opens it (the Collection page's "New deck" sends `?scan=collection`).
  const [scanFromCollection, setScanFromCollection] = useState(false);
  useEffect(() => {
    if (p.readOnly) return;
    const url = new URL(window.location.href);
    const scan = url.searchParams.get("scan");
    if (!scan) return;
    setScanFromCollection(scan === "collection");
    setPanel("scan");
    url.searchParams.delete("scan");
    window.history.replaceState(window.history.state, "", url.pathname + url.search + url.hash);
  }, [p.readOnly]);
  const [compareWith, setCompareWith] = useState<{ id: string; name: string } | null>(null);
  useEffect(() => {
    // Closing the drawer starts it fresh next time.
    if (panel !== "search" && panel !== "suggest") {
      setSuggestShown(false);
      setSearchSeed(undefined);
    }
  }, [panel]);
  const [visibility, setVisibility] = useState<Visibility>(p.visibility);
  const [copying, setCopying] = useState(false);
  const [editingTargets, setEditingTargets] = useState(false);
  const [editingPlays, setEditingPlays] = useState(false);
  const [playsIntro, setPlaysIntro] = useState(false);
  /** Asks first when a manual removal would put a role below target (David, Nov 7, 2026). */
  const [belowTarget, setBelowTarget] = useState<{ lines: string[]; proceed: () => void } | null>(null);

  return {
    preview,
    setPreview,
    previewSide,
    setPreviewSide,
    previewAt,
    setPreviewAt,
    sheet,
    setSheet,
    highlight,
    setHighlight,
    toggleHighlight,
    collapsed,
    setCollapsed,
    selecting,
    setSelecting,
    selected,
    setSelected,
    anchor,
    stopSelecting,
    prefs,
    updatePrefs,
    touring,
    setTouring,
    endTour,
    view,
    setView,
    editorGrid,
    railWidth,
    stage,
    dragRail,
    setRail,
    previewMode,
    floating,
    themeSettings,
    hidden,
    toggleHidden,
    quickAdd,
    fold,
    setFold,
    searchSeed,
    setSearchSeed,
    found,
    setFound,
    suggestShown,
    setSuggestShown,
    suggestFor,
    setSuggestFor,
    panel,
    setPanel,
    closePanel,
    scanFromCollection,
    compareWith,
    setCompareWith,
    visibility,
    setVisibility,
    copying,
    setCopying,
    editingTargets,
    setEditingTargets,
    editingPlays,
    setEditingPlays,
    playsIntro,
    setPlaysIntro,
    belowTarget,
    setBelowTarget,
  };
}

export type EditorUi = ReturnType<typeof useEditorUi>;
