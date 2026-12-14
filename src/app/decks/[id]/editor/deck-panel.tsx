"use client";

// The deck itself (refactor M5a): the commander picker for a new deck, quick add, the sticky toolbar (view, select,
// undo, save state), the highlight line and the cards. Reads the editor on its own.
import Link from "next/link";
import { planAdd, planSetQuantity, BOARD_LABELS } from "@/core/deck/model";
import { QuickAdd } from "../quick-add";
import { DeckToolbar } from "../deck-toolbar";
import { DeckView } from "../deck-views";
import { Toast } from "../deck-hero";
import { panelsIn, stageOf } from "@/core/layout/panels";
import { LayoutMenu } from "@/components/panel-layout/layout-menu";
import { useFrameOps } from "@/components/panel-layout/panel-shell";
import { CardSizeSlider } from "@/components/panel-layout/card-size-slider";
import { useEditor } from "./context";
import { useDeckPanels } from "./side-panels";
import { HeaderButton, SaveIndicator } from "./bits";
import { Plus } from "@/components/icons/plus";
import { Dices } from "@/components/icons/dices";
import { SquareCheck } from "@/components/icons/square-check";
import { Undo2 } from "@/components/icons/undo-2";
import { Redo2 } from "@/components/icons/redo-2";

/** What Visual grid and Stacks look like on automatic, so the size slider starts there. */
const AUTO_SIZE = { grid: 150, stacks: 190 } as const;

/** The deck toolbar's Layout button and card size slider (M5b). */
function LayoutTools() {
  const ed = useEditor();
  const panels = useDeckPanels();
  const available = new Set(panels.map((p) => p.id));
  const ops = useFrameOps(ed.layout, available, ed.setLayout);
  const sized = ed.view.view === "grid" || ed.view.view === "stacks" ? ed.view.view : null;
  // Panels that can be placed even while they aren't shown: the docked preview comes back from here too.
  const listed = [...panels.map((p) => ({ id: p.id, title: p.title })), ...(available.has("preview") || !ed.userId ? [] : [{ id: "preview", title: "Card preview" }])];
  return (
    <>
      {sized && (
        <CardSizeSlider
          // Phones too (Dec 5, 2026 review): two cards a row made 100 cards about 50 screens long.
          value={ed.cardSize(sized)}
          auto={AUTO_SIZE[sized]}
          onLive={ed.setLiveSize}
          onChange={(px) => {
            ed.setLiveSize(null);
            ed.setCardSize(sized, px);
          }}
        />
      )}
      <LayoutMenu
        breakpoint="xl"
        panels={listed}
        ops={{ ...ops, available: new Set(listed.map((p) => p.id)) }}
        isDefault={ed.layoutIsDefault}
        onReset={ed.resetLayout}
        className="px-2.5 text-sm"
      />
    </>
  );
}

/** "Who leads this deck?": the first thing a new deck asks. */
export function CommanderPicker() {
  const ed = useEditor();
  const { prefs, updatePrefs, run, say, setPanel } = ed;
  return (
    <div className="panel mb-5 border-accent/40 p-5 text-center sm:p-8">
      <h2 className="display text-2xl sm:text-3xl">Who leads this deck?</h2>
      <p className="mx-auto mt-2 max-w-md opacity-85">Pick a commander. Everything else, colors, suggestions and tags, follows from it.</p>
      <div className="mx-auto mt-4 max-w-md">
        <QuickAdd
          commanderOnly
          withBanned={prefs.allowBanned === true}
          onWithBanned={(on) => updatePrefs({ allowBanned: on })}
          onAdd={(card) => {
            const plan = planAdd(ed.state.entries, card, "commander");
            if (run(plan, card)) say(`${card.name} leads this deck.`, true);
            else if (!plan.ok) return plan.reason;
          }}
          onPreview={ed.setPreview}
        />
      </div>
      <div className="mt-3 flex flex-wrap items-center justify-center gap-x-4 gap-y-1">
        <button type="button" onClick={() => setPanel("spin")} className="btn min-h-11" title="Five random commanders to choose from">
          <Dices size={16} strokeWidth={2} aria-hidden />
          Spin the wheel
        </button>
        <button type="button" onClick={() => setPanel("import")} className="min-h-10 px-2 text-sm underline opacity-85 hover:opacity-100">
          Or import a list you already have
        </button>
        <Link href="/guide" className="min-h-10 px-2 text-sm underline opacity-85 hover:opacity-100">
          New here? Read the guide
        </Link>
      </div>
    </div>
  );
}

/** Quick add, the toolbar, the highlight line and the deck's cards. */
export function DeckPanel() {
  const ed = useEditor();
  const { readOnly, commanders, prefs, updatePrefs, run, say, flash, view, selecting, highlight, roles, counts, state, sections } = ed;
  const { entries } = state;
  // The cards grow while no side column shows a full panel (the left column collapsed, as before M5b).
  const available = new Set(useDeckPanels().map((p) => p.id));
  const roomy = !(["left", "right"] as const).some((side) => panelsIn(ed.layout, side, available).length > 0 && stageOf(ed.layout.widths[side]) === "full");
  return (
    <>
      {!readOnly && commanders.length > 0 && (
        <QuickAdd
          ref={ed.quickAdd}
          withBanned={prefs.allowBanned === true}
          onAdd={(card, board) => {
            const plan = planAdd(entries, card, board);
            if (run(plan, card)) {
              flash(card.oracle_id);
              say(`Added ${card.name} to the ${BOARD_LABELS[board].toLowerCase()}.`, true);
            } else if (!plan.ok) return plan.reason;
          }}
          onPreview={ed.setPreview}
          identity={ed.identity}
          onSeeAll={(text) => ed.openSearch(text)}
        />
      )}
      <Toast message={ed.notice} onUndo={ed.noticeUndo && state.past.length > 0 ? ed.undo : undefined} />

      {/* Stays in reach while scrolling a long deck. */}
      <div className="sticky top-0 z-20 -mx-4 mt-2 flex flex-wrap items-center gap-2 border-b border-foreground/10 bg-background/90 px-4 py-2 backdrop-blur sm:mx-0 sm:px-0">
        <div className="min-w-0 basis-full sm:basis-auto">
          <DeckToolbar settings={view} onChange={ed.setView} preview={ed.userId ? { value: ed.previewMode, onChange: (v) => updatePrefs({ previewMode: v }) } : undefined} />
        </div>
        <div className="flex items-center gap-2">
          <LayoutTools />
        </div>
        {!readOnly && (
          <div className="flex items-center gap-2 sm:ml-auto">
            <button
              type="button"
              onClick={() => (selecting ? ed.stopSelecting() : ed.setSelecting(true))}
              aria-pressed={selecting}
              title="Select several cards to move, tag or remove them at once (or Ctrl/Shift-click cards)"
              className="btn"
            >
              {selecting ? (
                "Done"
              ) : (
                <>
                  <SquareCheck size={16} strokeWidth={2} aria-hidden className="sm:hidden" />
                  <span className="sr-only sm:not-sr-only">Select</span>
                </>
              )}
            </button>
            {/* Add stays in reach while scrolling: it jumps back to the quick add box (Dec 5, 2026 review). */}
            {commanders.length > 0 && (
              <HeaderButton onClick={() => ed.quickAdd.current?.focus()} title="Add a card by name (or press /)" label="Add a card">
                <Plus size={16} strokeWidth={2} aria-hidden />
                <span className="hidden xl:inline">Add</span>
              </HeaderButton>
            )}
            {/* Icons only below xl, so the toolbar fits on one row on a laptop. */}
            <HeaderButton onClick={ed.undo} disabled={state.past.length === 0} title="Undo (Ctrl+Z)" label="Undo">
              <Undo2 size={16} strokeWidth={2} aria-hidden />
              <span className="hidden xl:inline">Undo</span>
            </HeaderButton>
            <HeaderButton onClick={ed.redo} disabled={state.future.length === 0} title="Redo (Ctrl+Shift+Z)" label="Redo">
              <Redo2 size={16} strokeWidth={2} aria-hidden />
              <span className="hidden xl:inline">Redo</span>
            </HeaderButton>
            <SaveIndicator status={ed.status} onRetry={ed.retry} />
          </div>
        )}
        {ed.tags.error && <span className="w-full text-sm text-amber-400">{ed.tags.error}</span>}
      </div>

      {highlight && (
        <div className="mt-3 flex flex-wrap items-center gap-2 rounded-md bg-amber-400/15 px-3 py-2 text-sm">
          {highlight.startsWith("role:") ? "Highlighting cards that fill" : "Highlighting cards tagged"} <strong>{ed.highlightLabel}</strong> (
          {ed.order.filter((l) => ed.matchesHighlight(l)).length} in this deck)
          <button onClick={() => ed.setHighlight(null)} className="ml-auto min-h-8 rounded border border-foreground/20 px-2 text-xs">
            Clear
          </button>
        </div>
      )}

      <div className={`mt-4 ${selecting ? "select-none" : ""}`}>
        {sections.length === 0 ? (
          commanders.length > 0 ? null : <p className="px-1.5 text-center text-sm opacity-75">You can also drag cards in from Scryfall.</p>
        ) : (
          <DeckView
            sections={sections}
            view={view.view}
            roomy={roomy}
            cardWidth={view.view === "grid" || view.view === "stacks" ? (ed.liveSize ?? ed.cardSize(view.view)) : null}
            collapsed={ed.collapsed}
            readOnly={readOnly}
            onToggle={(k) =>
              ed.setCollapsed((c) => {
                const next = new Set(c);
                if (next.has(k)) next.delete(k);
                else next.add(k);
                return next;
              })
            }
            onOpen={ed.clickLine}
            onHover={(l) => ed.setPreview(l.card)}
            onQuantity={(l, n) => {
              const plan = planSetQuantity(entries, l.card, l.board, n);
              ed.guardRemoval(plan, () => {
                if (run(plan) && n === 0) say(`Removed ${l.card.name}.`, true);
              });
            }}
            onCardDrop={view.group === "role" && !readOnly && roles.length > 0 ? ed.dropOnRole : undefined}
            shortBy={(sectionKey) => {
              // Mainboard role groups are keyed "main:<role>"; commander, companion and maybe never get a tile.
              if (!sectionKey.startsWith("main:")) return 0;
              const k = sectionKey.slice(5);
              const r = roles.find((x) => x.key === k);
              return r ? Math.max(0, r.target - (counts[k] ?? 0)) : 0;
            }}
            onSuggestRole={view.group === "role" && !readOnly ? (sectionKey) => ed.suggestForRole(sectionKey.slice(5)) : undefined}
          />
        )}
      </div>
    </>
  );
}
