# Redesign

## History

- **Nov 27, 2026:** demo built with stacked UI skills (UI UX Pro Max, Frontend Design, Impeccable, Web Design
  Guidelines, Webapp Testing). David liked it and put it on hold until the features were finished. Demo patch,
  screenshots and notes live in the project's `redesign/` folder.
- **Nov 30, 2026:** unslop-anything review of the demo. Worth fixing: (1) indigo + hot pink is the tool's top "AI
  default" palette, (2) pink meant both "main action" and "short", (3) the Sparkles icon on Suggest reads as AI,
  (4) pill buttons read as a template. David picked DNA icon B ("coming together") for Suggest.
- **Dec 4, 2026, milestone 1 (David took it off hold):** the demo ported onto the refactored code, with fixes 2-4:
  - Tokens (dark / light): background #161a2b / #eef0f6, panel #1e2338 / #ffffff, raised #2a3049 / #e3e6f0, lines
    #363d5a / #d4d8e6, text #ecebf4 / #181c2e, accent #2dd4bf / #0f766e (ink #042f2e / #ffffff; teal since Dec 4, was pink #ff6fae / #c0186a). The accent keeps the
    `--gold` token name until the rename (about 56 files).
  - The accent (teal) means the main action and selected states only. "Short" counts are amber (`text-amber-400`, deeper in light).
  - Custom roles keep the old gold #e8b54d (`roleColor` fallback), so it stays a role color, not the accent.
  - `.btn` radius 10 px (was a full pill). `.eyebrow` is sentence case in the body face (no tracked capitals).
  - Fonts: Bricolage Grotesque (titles, `opsz` 96, bold), Atkinson Hyperlegible Next (text; slashed zero).
  - Icons: lucide shapes copied into `src/components/icons/` (the lucide-react package cost 4 KB on the deck page), one file per icon since milestone 2 so lazy panels keep theirs out of the first load. Suggest uses `DnaIcon`, never Sparkles.
  - Home: hero built around a big example genome stripe (draws in once, off for reduced motion), role counts under
    it, "Decks people are building", "How a deck comes together" with icons.
  - Deck header: icons on Copy, Build your own, Suggest, Search, Scan, Playtest, Cut, Share, More; "100 of 100".
  - Accent: shipped pink in PR 303, then David picked teal (Dec 4, 2026) over pink, warm rose, gold and lime. Teal (hue
    173) sits between Ramp green and Card advantage blue, clear of the amber warnings. Contrast: 9.3 on the dark
    background, 4.8 on the light one.

## Still to roll out (later milestones)

- Page by page: editor left column, Find cards, card sheet, Stats, Bracket, collection, playtester, bot table (its
  button still has a hard-coded gold gradient in `table/engine-table-parts.tsx`), app icons (`apple-icon.tsx`, `icon`).
- Rename the `--gold` token to an accent name.
- Swap the remaining text symbols and emoji for icons (✦ foil marks, 🔒 🎲 💡 🔎).
- Site-wide unslop items: keyboard access for desktop playtester land/token piles, reduced-motion for two loading
  skeletons, `transition-all` in 2 places, placeholder-only labels (scanner name search, binder name, deck text box).
