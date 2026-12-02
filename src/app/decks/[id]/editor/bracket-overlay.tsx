"use client";

// The Bracket screen, with the refined estimate of how the deck plays. Loaded only when opened (refactor M5a), so
// the 1,000 sample games behind "how it plays" run only while the screen is open.
import { bracketRolesOf, estimatePower } from "@/core/brackets/power";
import { BracketPanel } from "../bracket-panel";
import { useEditor } from "./context";

export default function BracketOverlay() {
  const ed = useEditor();
  const { estimate, trees, tags, deckLines, archetypePick, readOnly } = ed;
  const tree = tags.tree;
  const oracleTags = tags.oracleTags;
  const archetype = archetypePick ? { archetype: archetypePick.detected.archetype, picked: archetypePick.picked } : null;
  // Refined bracket estimate (v2): how the deck plays, on top of the rules floor.
  const power =
    estimate && trees && tree
      ? estimatePower({
          lines: deckLines,
          // Standard roles from the cards' tags, not this deck's role settings (hidden roles, categories).
          rolesOf: bracketRolesOf(tree, (id) => oracleTags[id] ?? []),
          tagsOf: (id) => oracleTags[id] ?? [],
          estimate,
          // The sample games check the routes this archetype plays (bracket rethink, step 1).
          tree,
          archetype,
        })
      : null;
  return (
    <BracketPanel
      target={ed.bracket.target}
      estimate={estimate}
      lines={deckLines}
      readOnly={ed.ownerOnly}
      saveError={ed.bracket.saveError}
      comboError={ed.combos.error}
      paused={!!ed.sheet}
      power={power}
      onTarget={ed.bracket.setTarget}
      onOpenCard={ed.openLine}
      onClose={ed.closePanel}
      identity={ed.identity}
      maybeIds={new Set(ed.maybeLines.map((l) => l.card.oracle_id))}
      onAddToMaybe={readOnly ? undefined : (card) => ed.addWithNotice(card, "maybe")}
    />
  );
}
