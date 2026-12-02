"use client";

// The deck editor (refactor M5a): the page around the deck. The deck store and everything worked out from it live
// in ./editor (store.ts and the hooks beside it); each panel reads them with useEditor(), and panels that open
// from a button load the first time they open.
import { useEffect } from "react";
import dynamic from "next/dynamic";
import { deckAccentVars } from "@/lib/ui/deck-colors";
import { DropOverlay } from "./drop-overlay";
import { EditorProvider, useEditor, useEditorModel } from "./editor/context";
import { EditorHero } from "./editor/hero";
import { NarrowPanels, useDeckPanels } from "./editor/side-panels";
import { PanelShell } from "@/components/panel-layout/panel-shell";
import { DECK_DEFAULTS } from "./editor/panel-layout";
import { CommanderPicker, DeckPanel } from "./editor/deck-panel";
import { HoverPreview } from "./editor/preview-panel";
import { SelectionBar, SummaryPanel } from "./editor/summary-panel";
import { EditorOverlays } from "./editor/overlays";
import type { EditorProps } from "./editor/types";

export type { Visibility } from "./editor/types";

const EditorSheets = dynamic(() => import("./editor/sheets"), { ssr: false });
const DeckSocialSection = dynamic(() => import("./deck-social").then((m) => m.DeckSocialSection), { ssr: false });

export function DeckEditor(props: EditorProps) {
  const editor = useEditorModel(props);
  return (
    <EditorProvider value={editor}>
      <EditorPage />
    </EditorProvider>
  );
}

function EditorPage() {
  const ed = useEditor();
  const { readOnly, commanders, identity, previewMode, guest, deck } = ed;
  const panels = useDeckPanels();
  // The card sheet's code loads once the page is idle, so the first card you open doesn't wait for it.
  useEffect(() => {
    const warm = () => void import("./editor/sheets");
    // Safari has no requestIdleCallback: a short timer does the same job there.
    const idle = typeof window.requestIdleCallback === "function";
    const id = idle ? window.requestIdleCallback(warm) : window.setTimeout(warm, 1500);
    return () => (idle ? window.cancelIdleCallback(id) : window.clearTimeout(id));
  }, []);
  return (
    <main className="deck-colors" style={deckAccentVars(commanders.length ? identity : null) as React.CSSProperties | undefined}>
      {!readOnly && <DropOverlay onCard={ed.addWithNotice} onMessage={ed.say} />}
      <EditorHero />
      <div className={`mx-auto ${previewMode === "docked" ? "max-w-[1500px]" : ""} px-4 sm:px-6`}>
        <EditorOverlays />
        {/* Movable panels (M5b): Roles, Top tags and My tags on the left and the docked preview on the right, by default. */}
        <PanelShell breakpoint="xl" panels={panels} layout={ed.layout} onLayout={ed.setLayout} standardWidths={DECK_DEFAULTS.widths} className="mt-6">
          {commanders.length === 0 && !readOnly && <CommanderPicker />}
          <NarrowPanels />
          <DeckPanel />
        </PanelShell>
        {/* Full width under the editor. */}
        {!guest && (
          <div id="about" className="mt-6 scroll-mt-6">
            <DeckSocialSection deckId={deck.id} owner={!ed.ownerOnly} signedIn={!!ed.userId} visibility={ed.visibility} />
          </div>
        )}
        <HoverPreview />
        <SummaryPanel />
        <SelectionBar />
      </div>
      {(ed.sheetLine || ed.found) && <EditorSheets />}
    </main>
  );
}
