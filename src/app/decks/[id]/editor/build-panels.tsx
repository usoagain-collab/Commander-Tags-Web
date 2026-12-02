"use client";

// Panels that change what is in the deck (refactor M5a): import, scan, land base, the commander wheel, the Smart
// Cutter, the below-target question and the Plays editor. This file loads when one of them opens.
import dynamic from "next/dynamic";
import { planAdd } from "@/core/deck/model";
import { COLORS } from "@/core/deck/stats";
import { introPicks } from "@/core/tags/plays";
import { GENERAL_KEY } from "@/core/cutter/archetypes";
import { CUTTER } from "@/core/cutter/config";
import { overTarget } from "@/core/brackets/evaluate";
import { isLand } from "@/core/tags/roles";
import { useEditor } from "./context";
import { BelowTargetDialog } from "./bits";

const ImportPanel = dynamic(() => import("../deck-text-panel").then((m) => m.ImportPanel), { ssr: false });
const DeckScanPanel = dynamic(() => import("../scan-panel").then((m) => m.DeckScanPanel), { ssr: false });
const LandBasePanel = dynamic(() => import("../land-base-panel").then((m) => m.LandBasePanel), { ssr: false });
const SpinPanel = dynamic(() => import("../spin-panel").then((m) => m.SpinPanel), { ssr: false });
const CutterPanel = dynamic(() => import("../cutter-panel").then((m) => m.CutterPanel), { ssr: false });
const PlaysEditor = dynamic(() => import("../plays-editor").then((m) => m.PlaysEditor), { ssr: false });

/** Panels that change what's in the deck: import, scan, land base, the commander wheel, the Smart Cutter. */
export default function BuildPanels() {
  const ed = useEditor();
  const { panel, setPanel, readOnly, ownerOnly, guest, deck, commanders, state, tags, run, say } = ed;
  const { entries, printings, cards } = state;
  return (
    <>
      {panel === "import" && !readOnly && <ImportPanel entries={entries} printings={printings} deckCards={cards} onApply={ed.applyImport} onClose={() => setPanel(null)} />}
      {panel === "scan" && !readOnly && (
        <DeckScanPanel
          deckName={deck.name}
          canAddCommander={commanders.length === 0}
          alsoCollection={ed.scanFromCollection}
          onAdd={ed.addScanned}
          onAddToCollection={ed.userId && !guest ? ed.scanToCollection : undefined}
          onClose={() => setPanel(null)}
        />
      )}
      {panel === "lands" && !readOnly && (
        <LandBasePanel
          priceSource={ed.priceSource}
          identity={ed.identity ? COLORS.filter((c) => ed.identity!.has(c)) : null}
          target={ed.landTarget}
          landCount={ed.counts[ed.landRoleKey] ?? 0}
          {...ed.landStats()}
          inDeck={(id) => Object.keys(entries).some((k) => k.endsWith(`|${id}`))}
          onApply={ed.applyLandBase}
          onClose={() => setPanel(null)}
        />
      )}
      {panel === "spin" && !readOnly && (
        <SpinPanel
          tree={tags.tree}
          onClose={() => setPanel(null)}
          onChoose={(card) => {
            if (run(planAdd(entries, card, "commander"), card)) {
              setPanel(null);
              say(`${card.name} leads this deck.`, true);
            }
          }}
        />
      )}
      {panel === "cutter" && !ownerOnly && tags.tree && (
        <CutterPanel
          deckId={deck.id}
          lines={[...commanders, ...ed.mainLines]}
          roleKeysOf={ed.lineRoleKeys}
          tagsOf={(id) => tags.oracleTags[id] ?? []}
          roles={ed.roles}
          tree={tags.tree}
          themesFor={(list) => ed.steeredThemes(list.map((c) => ({ oracle: c.tags, art: [], commander: c.commander, land: isLand(c.card.type_line) })), ed.roleTagSet)}
          keysOf={ed.keysOfTags}
          rolesFor={(c, t) => ed.visibleRoleKeys(c, t)}
          combos={ed.combos.combos}
          bracketFindings={ed.estimate ? overTarget(ed.estimate, ed.bracket.target) : []}
          bracket={{ target: ed.bracket.target, deck: ed.bracketDeck }}
          identity={ed.identity}
          dismissedSuggestions={ed.dismissed.dismissed}
          state={ed.cutter.state}
          setState={ed.cutter.setState}
          prefs={ed.cutterSettings.prefs}
          setPrefs={ed.cutterSettings.setPrefs}
          saveError={ed.cutter.saveError ?? ed.cutterSettings.saveError}
          paused={!!ed.sheet}
          onApply={ed.applyCuts}
          onOpenCard={ed.openLine}
          onSuggestRole={(key) => {
            setPanel(null);
            ed.suggestForRole(key);
          }}
          onClose={ed.closePanel}
        />
      )}
      {ed.belowTarget && (
        <BelowTargetDialog
          lines={ed.belowTarget.lines}
          onCancel={() => ed.setBelowTarget(null)}
          onRemove={(stopWarning) => {
            if (stopWarning) ed.cutterSettings.setPrefs((pr) => ({ ...pr, belowTargetWarning: false }));
            ed.belowTarget!.proceed();
            ed.setBelowTarget(null);
          }}
        />
      )}
      {ed.editingPlays && !ownerOnly && <PlaysOverlay />}
    </>
  );
}

/** "What this deck plays": the Plays editor, or its first-time version with the commander's likely tags ticked. */
function PlaysOverlay() {
  const ed = useEditor();
  const { ranked, plays, themes, playsIntro, setPlaysIntro } = ed;
  const guess = ranked[0] && ranked[0].archetype.key !== GENERAL_KEY && ranked[0].score >= CUTTER.archetypeFloor ? ranked[0].archetype.key : null;
  return (
    <PlaysEditor
      plays={playsIntro ? introPicks(plays, themes, guess) : plays}
      intro={playsIntro}
      themes={themes}
      ranked={ranked}
      labelOf={ed.tagLabel}
      onSave={(next) => {
        setPlaysIntro(false);
        ed.savePlaysFromEditor(next);
      }}
      onClose={() => {
        setPlaysIntro(false);
        ed.setEditingPlays(false);
      }}
    />
  );
}
