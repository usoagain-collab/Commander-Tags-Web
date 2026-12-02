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
import { LeftRail, NarrowPanels } from "./editor/side-panels";
import { CommanderPicker, DeckPanel } from "./editor/deck-panel";
import { DockedPreview, HoverPreview } from "./editor/preview-panel";
import { SelectionBar, SummaryPanel } from "./editor/summary-panel";
import { EditorOverlays } from "./editor/overlays";
import type { EditorProps } from "./editor/types";

export type { Visibility } from "./editor/types";

const EditorSheets = dynamic(() => import("./editor/sheets"), { ssr: false });
const DeckSocialSection = dynamic(() => import("./deck-social").then((m) => m.DeckSocialSection), { ssr: false });

/** Written out whole so Tailwind sees each class. --rail is the width the user dragged; the cards always keep some room. */
const EDITOR_COLUMNS = {
  none: "xl:grid-cols-[min(var(--rail),calc(100vw_-_500px))_minmax(0,1fr)]",
  docked: "lg:grid-cols-[minmax(0,1fr)_240px] xl:grid-cols-[min(var(--rail),calc(100vw_-_740px))_minmax(0,1fr)_240px]",
};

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
        <div
          ref={ed.editorGrid}
          style={{ "--rail": `${ed.railWidth}px` } as React.CSSProperties}
          className={`mt-6 grid gap-6 ${EDITOR_COLUMNS[previewMode === "docked" ? "docked" : "none"]}`}
        >
          {/* Wide screens: the role profile gets its own column on the left, as wide as the user drags it. */}
          <LeftRail />
          <div className="min-w-0">
            {commanders.length === 0 && !readOnly && <CommanderPicker />}
            <NarrowPanels />
            <DeckPanel />
          </div>
          {previewMode === "docked" && <DockedPreview />}
          {/* Full width under the editor (it used to fall into the narrow left column on wide screens). */}
          {!guest && (
            <div id="about" className="col-span-full scroll-mt-6">
              <DeckSocialSection deckId={deck.id} owner={!ed.ownerOnly} signedIn={!!ed.userId} visibility={ed.visibility} />
            </div>
          )}
        </div>
        <HoverPreview />
        <SummaryPanel />
        <SelectionBar />
      </div>
      {(ed.sheetLine || ed.found) && <EditorSheets />}
    </main>
  );
}
