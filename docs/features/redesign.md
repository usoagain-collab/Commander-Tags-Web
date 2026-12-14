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
    #363d5a / #d4d8e6, text #ecebf4 / #181c2e, accent #2dd4bf / #0f766e (ink #042f2e / #ffffff; teal since Dec 4, was pink #ff6fae / #c0186a). The accent token was
    named `--gold` until milestone 2 renamed it `--accent`.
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

- **Dec 4, 2026, milestone 2 (rollout, PRs 305-307):**
  - Every emoji and text symbol used as an icon is a drawn icon now: card rows, role bars, Top tags, card sheet,
    printing picker, Find cards, Stats, Bracket, Smart Cutter, Spin, history, likes, collection, scanner, panel menus,
    playtester, bot table, playgroups, browse. Arrows inside sentences ("3 → 4 copies") stay as text.
  - Icons are one file each in `src/components/icons/` (README there). With one shared file, webpack put every icon
    used by any lazy panel into the deck page's first load.
  - No tracked-out capital labels left outside admin pages.
  - Token rename: `--gold` is `--accent` (`text-accent`, `bg-accent`, `.btn-accent`, `--accent-ink`, `--accent-hover`).
    Button props that meant "the main action" are `primary` (was `gold`).
  - Bot table's big button uses the accent instead of a hard-coded gold gradient. App icons sit on the indigo
    background (#161a2b).
  - Unslop items: playtester land piles are real buttons (Enter taps one, the menu key opens counters and moves),
    loading skeletons stop pulsing for reduced motion, no `transition-all`, labels on the inputs that only had
    placeholders.

- **Dec 6, 2026, home first screen (David: "show, don't tell, minimal words"):** the genome stripe hero said too little
  to a new visitor, and scanning and playtesting never showed. Three mockups (live deck window; Scan / Build / Playtest
  tiles; real-card wall by role) were drawn on the live site; David picked Scan / Build / Playtest. The hero is now a
  one-line headline ("Commander decks, from binder to table."), the two buttons, and three pictures made of real cards
  (`src/components/home-hero.tsx`): a phone scanning Sol Ring into a binder, Omo with role bars and a suggestion, and a
  dealt opening hand (deals in once, off for reduced motion). The "How a deck comes together" steps were dropped: the
  tiles show the same thing.

## Still open

- The deck page's first load is about 1 KB over its 200 KB budget (201.5 KB measured in the cloud; main was 200.9
  after milestone 1). Worth a look when something else in the editor is trimmed.
- The bot table keeps its warm lamp light on the felt (part of its look, not the accent).
