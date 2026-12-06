# Collection page (`src/app/collection/`)

Your cards by printing and finish, in binders and boxes, with import, export, moving and the scanner.

| File | What |
| --- | --- |
| `page.tsx`, `collection-view.tsx` | Loads the collection and renders Visual grid / Stacks / Text with group, sort and filter |
| `collection-layout.tsx` | Panels (Summary, Binders and boxes, Filters and sort, Card preview) on the shared panel shell |
| `collection-parts.tsx` | Smaller pieces of the view |
| `collection-sheet.tsx` | A card's sheet: every printing with − / +, finish, Which printing?, Add a printing |
| `locations-ui.tsx` | Binder chips, header with cover art, Customize panel, `BinderPages` |
| `move-ui.tsx`, `collection-moves.ts` | Drag onto a binder, right-click Move menu, Select bar, How many? |
| `import-collection.ts` | Import parsing and name resolving |
| `scan-cards.tsx` | 📷 Scan cards: where the cards go, then the scanner |
| `trade-ui.tsx`, `use-trade-view.ts` | Trade binders: For trade chip, trade binder chips, rule editor, For trade control in the sheet, which rows each one shows |

- Logic lives in `src/core/deck/collection.ts`, `collection-view.ts`, `collection-targets.ts`, `locations.ts`, `trade-rules.ts`;
  loading and saving in `src/lib/deck/use-collection.ts` and `use-locations.ts`.
- A binder's own look and card size win inside that binder. New style fields need only a default in `readLocationStyle`.
- History and David's choices: `docs/features/collection.md`.
