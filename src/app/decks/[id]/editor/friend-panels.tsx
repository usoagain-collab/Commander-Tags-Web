"use client";

// Panels about sharing and playing with others (refactor M5a): share, build together, packages, suggestions and
// the game log. This file loads when one of them opens.
import dynamic from "next/dynamic";
import { planAddPackage } from "@/core/deck/packages";
import { planSuggestion } from "@/core/deck/suggestions";
import { useEditor } from "./context";

const SharePanel = dynamic(() => import("../share-panel").then((m) => m.SharePanel), { ssr: false });
const CobuildPanel = dynamic(() => import("../cobuild-panel").then((m) => m.CobuildPanel), { ssr: false });
const PackagesPanel = dynamic(() => import("../packages-panel").then((m) => m.PackagesPanel), { ssr: false });
const SuggestionsPanel = dynamic(() => import("../suggestions-panel").then((m) => m.SuggestionsPanel), { ssr: false });
const GameLogPanel = dynamic(() => import("../game-log-panel").then((m) => m.GameLogPanel), { ssr: false });

/** Panels about sharing and playing with others: share, build together, packages, suggestions, the game log. */
export default function FriendPanels() {
  const ed = useEditor();
  const { panel, setPanel, readOnly, ownerOnly, guest, deck, state, commanders, run, say, suggestions } = ed;
  const { entries, cards } = state;
  return (
    <>
      {panel === "share" && !ownerOnly && (
        <SharePanel
          deckId={deck.id}
          visibility={ed.visibility}
          onChange={ed.setVisibility}
          onClose={() => setPanel(null)}
          preview={{
            name: deck.name,
            art: commanders.find((l) => l.card.image_art_crop)?.card.image_art_crop ?? null,
            line: `${commanders.map((l) => l.card.name).join(" & ") || "Commander deck"} · ${ed.size} cards · Bracket ${ed.bracket.target}`,
          }}
        />
      )}
      {panel === "cobuild" && !readOnly && !guest && (
        <CobuildPanel deckId={deck.id} onClose={() => setPanel(null)} onLeft={() => window.location.assign("/decks")} onChanged={() => void ed.cobuildInfo.reload()} />
      )}
      {panel === "packages" && (
        <PackagesPanel
          userId={ed.userId}
          readOnly={readOnly}
          sources={ed.packageSources(ed.selectedLines)}
          cards={cards}
          onAdd={(items, board, name) => {
            const r = planAddPackage(entries, items, board, name);
            if (!run(r.plan, items.map((i) => i.card))) return;
            const extra = [
              r.already.length ? `${r.already.length === 1 ? "1 card was" : `${r.already.length} cards were`} already here` : "",
              r.skipped.length ? `skipped ${r.skipped.length}: ${r.skipped[0]}` : "",
            ].filter(Boolean);
            say(`${r.plan.ok ? r.plan.change.label : ""}.${extra.length ? ` ${extra.join("; ")}.` : ""} Ctrl+Z undoes it.`, true);
          }}
          onClose={() => setPanel(null)}
        />
      )}
      {panel === "suggestions" && suggestions.available !== false && (
        <SuggestionsPanel
          owner={!ownerOnly}
          suggestions={suggestions}
          entries={entries}
          cards={cards}
          identity={commanders.length ? ed.identity : null}
          onPreview={ed.setPreview}
          onUse={(adds, cuts, how) => {
            const { plan, done, skipped } = planSuggestion(entries, adds, cuts, how);
            if (!run(plan, adds)) return false;
            say(`${how === "apply" ? "Applied" : "Added"} ${done} ${done === 1 ? "change" : "changes"}${skipped.length ? `; skipped ${skipped.length}` : ""}. Ctrl+Z undoes it.`, true);
            return true;
          }}
          onClose={() => setPanel(null)}
        />
      )}
      {panel === "games" && !ownerOnly && (
        <GameLogPanel
          log={ed.gameLog}
          deckCards={[...commanders, ...ed.mainLines].map((l) => ({ oracle_id: l.card.oracle_id, name: l.card.name })).sort((a, b) => a.name.localeCompare(b.name))}
          nameOf={(id) => cards[id]?.name ?? "A card no longer in the deck"}
          onClose={() => setPanel(null)}
        />
      )}
    </>
  );
}
