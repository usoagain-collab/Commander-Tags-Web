"use client";

// Panels that look at the deck, or at it beside others (refactor M5a): bracket, stats, compare, similar decks,
// history and export. This file loads when one of them opens.
import dynamic from "next/dynamic";
import { parseKey } from "@/core/deck/model";
import { useEditor } from "./context";
import { useDeckPrice } from "./summary-panel";

const BracketOverlay = dynamic(() => import("./bracket-overlay"), { ssr: false });
const StatsPanel = dynamic(() => import("../stats-panel").then((m) => m.StatsPanel), { ssr: false });
const ComparePanel = dynamic(() => import("../compare-panel").then((m) => m.ComparePanel), { ssr: false });
const SimilarPanel = dynamic(() => import("../similar-panel").then((m) => m.SimilarPanel), { ssr: false });
const HistoryPanel = dynamic(() => import("../history-panel").then((m) => m.HistoryPanel), { ssr: false });
const ExportPanel = dynamic(() => import("../deck-text-panel").then((m) => m.ExportPanel), { ssr: false });

/** Panels that look at the deck, or at it beside others: bracket, stats, compare, similar decks, history, export. */
export default function ReviewPanels() {
  const ed = useEditor();
  const { panel, setPanel, readOnly, ownerOnly, deck, state, commanders, roles, counts, status } = ed;
  const { entries, cards, categories, printings } = state;
  const price = useDeckPrice();
  const rows = () => Object.entries(entries).map(([k, quantity]) => ({ ...parseKey(k), quantity }));
  return (
    <>
      {panel === "bracket" && <BracketOverlay />}
      {panel === "stats" && (
        <StatsPanel
          history={ownerOnly ? undefined : { deckId: deck.id, source: ed.priceSource, total: price }}
          lines={ed.deckLines}
          identity={ed.identity}
          roles={roles}
          roleCounts={counts}
          roleKeysOf={ed.lineRoleKeys}
          paused={!!ed.sheet}
          onOpenCard={ed.openLine}
          onClose={ed.closePanel}
          onSetLandTarget={ownerOnly ? undefined : (n) => ed.roleSettings.setTargets((t) => ({ ...t, lands: n }))}
        />
      )}
      {panel === "compare" && (
        <ComparePanel
          deckId={deck.id}
          deckName={deck.name}
          userId={ed.userId}
          rows={rows()}
          cards={cards}
          commanderIds={commanders.map((l) => l.card.oracle_id)}
          roles={roles}
          roleCounts={counts}
          rolesOfCard={ed.visibleRoleKeys}
          maybeIds={new Set(ed.maybeLines.map((l) => l.card.oracle_id))}
          onAddToMaybe={readOnly ? undefined : (card) => ed.addWithNotice(card, "maybe")}
          initialOther={ed.compareWith}
          onClose={() => setPanel(null)}
        />
      )}
      {panel === "similar" && (
        <SimilarPanel
          deckId={deck.id}
          rows={rows()}
          cards={cards}
          commanders={commanders.map((l) => ({ oracle_id: l.card.oracle_id, name: l.card.name }))}
          onCompare={(d) => {
            ed.setCompareWith(d);
            setPanel("compare");
          }}
          onClose={() => setPanel(null)}
        />
      )}
      {panel === "history" && !ownerOnly && (
        <HistoryPanel
          deckId={deck.id}
          current={{ entries, categories, printings }}
          cards={cards}
          savedTick={status.state === "saved" ? state.past.length + state.future.length * 10000 : null}
          canSnapshot={status.state === "saved"}
          onRestore={(plan, newCards) => {
            if (!plan.ok) return ed.say(plan.reason);
            ed.commit(plan.change, newCards);
            ed.say(`${plan.change.label}: done. Your previous deck was saved as a version; Ctrl+Z undoes the restore.`);
          }}
          onClose={() => setPanel(null)}
        />
      )}
      {panel === "export" && <ExportPanel deckName={deck.name} entries={entries} printings={ed.shownPrintings} cards={cards} splits={ed.splits} onClose={() => setPanel(null)} />}
    </>
  );
}
