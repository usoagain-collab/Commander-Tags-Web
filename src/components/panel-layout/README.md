# Movable panels (`src/components/panel-layout/`)

One layout shell for the deck page and the collection: the cards always in the middle, each panel left, right, top,
bottom or hidden. The placement logic is pure in `src/core/layout/` (`panels.ts`, `card-size.ts`, tested).

| File | What |
| --- | --- |
| `panel-shell.tsx` | `PanelShell` (wide screens) and `NarrowStack` (one column below the page's breakpoint) |
| `panel-frame.tsx` | A panel's header with its ⋯ menu and mouse drag |
| `drop-zones.tsx` | The five drop places shown while dragging a panel |
| `layout-menu.tsx`, `pop-menu.tsx` | The toolbar's ▦ Layout button (every panel, Reset layout) and the small menus |
| `side-handle.tsx` | Drag-to-resize for side columns |
| `card-size-slider.tsx` | Card size for Visual grid and Stacks |
| `types.ts` | Panel definitions a page passes in |

- Layouts save per account and per page in `profiles.tag_view["layout:<page>"]`, card size in `["cardSize:<page>"]`.
  `useTagViewPrefs` saves only the keys a page changed, so two open pages never overwrite each other.
- Pages: deck `src/app/decks/[id]/editor/side-panels.tsx` + `panel-layout.ts`; collection `src/app/collection/collection-layout.tsx`.
- Browser tests: `e2e/app/layout.spec.ts`, `e2e/phone/layout.spec.ts`. History: `docs/features/editor.md` (Movable panels).
