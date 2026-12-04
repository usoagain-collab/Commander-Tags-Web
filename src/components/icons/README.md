# Icons (`src/components/icons/`)

Drawn icons for buttons and labels, used instead of emoji and text symbols (redesign, Dec 2026).

- Shapes are copied from [lucide](https://lucide.dev) (ISC license) as plain SVG. The lucide-react package added about
  4 KB to the deck page, which sits at its 200 KB budget.
- **One file per icon**, imported directly: `import { Lock } from "@/components/icons/lock";`. Webpack keeps a module
  whole, so a single shared icons file put every icon used anywhere on a page (lazy panels too) into its first load.
- `icon.tsx` is the shared frame (24 px grid, stroke 2, `aria-hidden` by default; pass `aria-label` to make an icon speak).
- Suggest uses `DnaIcon` (`dna.tsx`, David's pick, Nov 30, 2026). Never a sparkle.
- To add one: copy the shapes from lucide's SVG into a new `<kebab-name>.tsx` like the others.
