"use client";

// The editor's one shared model (refactor M5a). `useEditorModel` builds it from the store and the hooks beside it;
// every panel reads it with `useEditor()` instead of taking dozens of props, so a panel can move anywhere on the
// page (M5b) without the page wiring it up again.
import { createContext, useContext, type ReactNode } from "react";
import { useDeckStore } from "./store";
import { useEditorUi } from "./ui";
import { useEditorSettings } from "./settings";
import { useEditorData } from "./data";
import { useEditorThemes } from "./themes";
import { useEditorActions } from "./actions";
import { useEditorSelection } from "./selection";
import type { EditorProps } from "./types";

const NO_SPLITS = {};

export function useEditorModel(props: EditorProps) {
  const { deck, readOnly, userId, guest = false, cobuilder = false } = props;
  const store = useDeckStore({
    deckId: deck.id,
    deckName: deck.name,
    initialEntries: props.initialEntries,
    initialCategories: props.initialCategories,
    initialPrintings: props.initialPrintings,
    initialSplits: props.initialSplits ?? NO_SPLITS,
    initialCards: props.initialCards,
    readOnly,
    cobuilder,
    guest,
    userId,
  });
  const ui = useEditorUi({ readOnly, savedTagView: props.savedTagView, hiddenTags: props.hiddenTags, userId, visibility: deck.visibility });
  const settings = useEditorSettings(props, store, ui);
  const data = useEditorData(props, store, ui, settings);
  const themes = useEditorThemes(props, store, ui, settings, data);
  const actions = useEditorActions(props, store, ui, settings, data, themes);
  const selection = useEditorSelection(props, store, ui, settings, data, actions);
  return {
    props,
    deck,
    readOnly,
    userId,
    guest,
    cobuilder,
    ...store,
    ...ui,
    ...settings,
    ...data,
    ...themes,
    ...actions,
    ...selection,
  };
}

export type Editor = ReturnType<typeof useEditorModel>;

const EditorContext = createContext<Editor | null>(null);

export function EditorProvider({ value, children }: { value: Editor; children: ReactNode }) {
  return <EditorContext.Provider value={value}>{children}</EditorContext.Provider>;
}

/** The deck editor's model, for any panel inside the editor. */
export function useEditor(): Editor {
  const ed = useContext(EditorContext);
  if (!ed) throw new Error("useEditor must be used inside the deck editor.");
  return ed;
}
