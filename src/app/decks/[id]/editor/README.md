# Deck editor internals (`src/app/decks/[id]/editor/`)

`deck-editor.tsx` (one level up) is a short shell. Everything it needs is built here and joined in `context.tsx`
into one object that every panel reads with `useEditor()`.

| File | What |
| --- | --- |
| `store.ts` | Cards, undo / redo, autosave, co-build refresh; `run`, `commit`, `prepare` |
| `ui.ts` | Open panel, card sheet, selection, highlight |
| `settings.ts` | Everything that saves outside undo: deck image, mana values, Plays, flags, mixed copies, per-deck settings hooks, plus your collection, wish list, default printings and My tags |
| `data.ts` | Lines, roles, sections, warnings derived from the store |
| `themes.ts` | Top tags, Suggest themes, archetype (loaded after the page) and Plays |
| `actions.ts`, `selection.ts` | Editor actions and bulk selection |
| `context.tsx`, `types.ts` | `EditorProvider`, `useEditor()` and its type |
| `side-panels.tsx`, `panel-layout.ts` | Which panels the deck page has and where they sit (shared panel shell) |
| `deck-panel.tsx`, `summary-panel.tsx`, `preview-panel.tsx`, `hero.tsx`, `bits.tsx` | The always-shown parts (`bits.tsx`: header and fold buttons, save indicator, below-target question) |
| `overlays.tsx`, `build-panels.tsx`, `review-panels.tsx`, `friend-panels.tsx`, `bracket-overlay.tsx`, `find-drawer.tsx`, `sheets.tsx` | Lazy panel groups (`next/dynamic`) |

- One user action = one `Change` through `run` / `commit`, so it is one Ctrl+Z and one save.
- A new panel goes in one of the lazy groups, never straight into the shell (bundle budget 200 KB).
- `panel-layout.ts` is named so on purpose: a file named `layout.ts` here would become a Next route file.
