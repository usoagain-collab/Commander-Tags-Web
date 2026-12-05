"use client";

// The card sheet (refactor M5a): a deck card with its moves, printings, notes, tags and category, or a search
// result or suggestion with add buttons. Loaded the first time a card opens (and warmed up after the page loads).
import { entryKey, planCategory, planMove, planPrinting, planSetQuantity, statusLabel, type Board } from "@/core/deck/model";
import { printingIdFromImage } from "@/core/deck/printing";
import { shownParts } from "@/core/deck/collection-targets";
import { CardSheet } from "../card-sheet";
import { ActionButton } from "../card-sheet-parts";
import { CategoryPicker, SheetMyTags } from "../my-tags-ui";
import { CardNoteField } from "../card-note-field";
import { useEditor } from "./context";

/** Owner extras under a deck card: note, category, Smart Cutter lock and My tags. */
function DeckCardExtras() {
  const ed = useEditor();
  const line = ed.sheetLine!;
  const { cardNotes, roles, myTags, state, run, locked } = ed;
  const id = line.card.oracle_id;
  return (
    <>
      {cardNotes.available && <CardNoteField key={id} note={cardNotes.notes[id] ?? ""} onSave={(text) => cardNotes.save(id, text)} />}
      {(line.board === "main" || line.board === "commander") && roles.length > 0 && (
        <CategoryPicker
          value={state.categories[entryKey(line.board, id)] ?? null}
          automatic={ed.roleKeysOf(line.card).map((k) => roles.find((r) => r.key === k)?.name ?? k)}
          roles={roles.map((r) => ({ key: r.key, name: r.name }))}
          onChange={(key, name) => run(planCategory(state.categories, line.card, line.board, key, name))}
        />
      )}
      {line.board === "main" && (
        <button
          type="button"
          onClick={() => ed.toggleLock(line.card, !locked.has(id))}
          className="min-h-11 rounded-lg border border-foreground/20 px-3 text-sm"
          title="The Smart Cutter never suggests cutting a locked card"
        >
          {locked.has(id) ? "🔓 Unlock (the Smart Cutter may suggest it)" : "🔒 Lock: never suggest cutting"}
        </button>
      )}
      {ed.userId && (
        <SheetMyTags
          tags={myTags.tags}
          onCard={new Set(state.tagCards[id] ?? [])}
          onToggle={(t, on) => ed.toggleMyTag(t, [line.card], on)}
          onCreate={async (name, scope) => {
            const made = await myTags.create(name, scope);
            if (typeof made === "string") return made;
            ed.toggleMyTag(made, [line.card], true);
            return null;
          }}
        />
      )}
    </>
  );
}

function DeckCardSheet() {
  const ed = useEditor();
  const line = ed.sheetLine!;
  const { ownerOnly, readOnly, userId, guest, state, roles, run, say, setSheet, guardRemoval, wishlist, splits } = ed;
  const { printings, cards } = state;
  const id = line.card.oracle_id;
  const key = entryKey(line.board, id);
  const own = cards[id]?.mana_value ?? line.card.mana_value;
  return (
    <CardSheet
      deckId={ed.deck.id}
      line={{ ...line, printing: ed.shownPrintings[key] ?? line.printing }}
      index={ed.sheetIndex}
      total={ed.order.length}
      warnings={ed.warningsFor(line)}
      roleKeys={ed.lineRoleKeys(line)}
      flags={ed.flags[id] ?? 0}
      isCover={ed.coverId === id}
      onCover={ownerOnly ? undefined : (on) => ed.chooseCover(on ? id : null)}
      manaValue={{ own, counted: ed.manaValues[id] ?? null, onChange: ownerOnly ? undefined : (v) => ed.setManaValue(id, v, own) }}
      wish={userId ? { on: wishlist.has(id), onToggle: async () => say(await wishlist.toggle(id)) } : undefined}
      collection={ed.collectionBox(id, shownParts(line, splits, cards[id]).at(-1)!)}
      mixed={{ parts: splits[key] ?? [], onChange: (parts) => ed.saveSplit(line.board, id, parts) }}
      onClearFlags={ownerOnly ? undefined : () => ed.clearFlags(id)}
      addToMyDecks={readOnly && !guest && !!userId}
      extra={readOnly ? null : <DeckCardExtras />}
      roles={roles}
      tags={ed.tags}
      highlight={ed.highlight}
      readOnly={readOnly}
      onTag={(slug) => {
        ed.toggleHighlight(slug);
        setSheet(null); // show the highlighted cards
      }}
      onMove={(to) => {
        const plan = planMove(state.entries, line.card, line.board, to);
        guardRemoval(plan, () => {
          if (run(plan)) setSheet({ oracle_id: id, board: to });
        });
      }}
      onQuantity={(n) => {
        const plan = planSetQuantity(state.entries, line.card, line.board, n);
        guardRemoval(plan, () => {
          if (run(plan) && n === 0) say(`Removed ${line.card.name}.`, true);
        });
      }}
      pickedHere={!!printings[key]}
      myDefault={ed.preferred[id] ?? null}
      onSetDefault={async (to) => {
        const { card, board } = line;
        const problem = await ed.setDefault(card.oracle_id, to);
        if (problem) return say(problem);
        say(to ? `${to.set_name} is now your default ${card.name} in all your decks.` : `Cleared your default ${card.name}.`);
        // A plain pick of the same printing would stop this deck following the default later. Foil stays a pick.
        const pick = printings[entryKey(board, card.oracle_id)];
        if (to && pick?.id === to.id && !pick.foil) run(planPrinting(printings, card, board, null));
      }}
      onPrinting={(to) => {
        const plan = planPrinting(printings, line.card, line.board, to);
        if (run(plan) && plan.ok) say(`${plan.change.label}. Ctrl+Z undoes it.`);
      }}
      onPrev={() => ed.step(-1)}
      onNext={() => ed.step(1)}
      onClose={() => setSheet(null)}
      onSearchWording={
        readOnly
          ? undefined
          : (query, label) => {
              setSheet(null);
              ed.openSearch(query, label);
            }
      }
    />
  );
}

/**
 * Find cards: a search result or suggestion in the card sheet. Same sheet as a deck card (both faces, rules text,
 * tags), with add buttons in place of the deck-row ones. Prev / Next step through the list it came from.
 */
function FoundSheet() {
  const ed = useEditor();
  const f = ed.found!;
  const card = f.list[f.index];
  if (!card) return null;
  const { entries } = ed.state;
  const { dismissed, setFound, tags, say, wishlist, userId } = ed;
  const id = card.oracle_id;
  const n = (b: Board) => entries[entryKey(b, id)] ?? 0;
  const status =
    n("commander") > 0
      ? "Your commander"
      : n("main") > 0
        ? `In your mainboard${n("main") > 1 ? ` ×${n("main")}` : ""}${n("maybe") ? ", and on your maybeboard" : ""}`
        : n("maybe") > 0
          ? "On your maybeboard"
          : "Not in this deck yet";
  const shownStatus = dismissed.dismissed.has(id) ? `${status} · marked Not for this deck` : status;
  const move = (by: number) => setFound({ ...f, index: (f.index + by + f.list.length) % f.list.length });
  return (
    <CardSheet
      deckId={ed.deck.id}
      line={{ board: "main", quantity: 0, card }}
      index={f.index}
      total={f.list.length}
      warnings={statusLabel(card) === "Banned" ? ["Banned in Commander"] : statusLabel(card) === "Preview" ? ["Not released yet"] : []}
      roleKeys={ed.roleKeysOf(card)}
      roles={ed.roles}
      tags={tags}
      highlight={null}
      readOnly={false}
      onTag={(slug) => {
        // A tag on a card you're browsing: the picks with that tag, in the Suggested tab.
        if (!tags.tree) return;
        setFound(null);
        ed.openSuggest({ label: tags.tree.label(slug), slugs: [...tags.tree.descendants([slug])] });
      }}
      onMove={() => undefined}
      onQuantity={() => undefined}
      onPrinting={() => undefined}
      pickedHere={false}
      myDefault={ed.preferred[id] ?? null}
      onSetDefault={() => undefined}
      isCover={false}
      onCover={() => undefined}
      onPrev={() => move(-1)}
      onNext={() => move(1)}
      onClose={() => setFound(null)}
      wish={userId ? { on: wishlist.has(id), onToggle: async () => say(await wishlist.toggle(id)) } : undefined}
      collection={ed.collectionBox(id, { printingId: printingIdFromImage(card.image_normal), foil: false, quantity: 1 })}
      onSearchWording={(query, label) => {
        setFound(null);
        ed.openSearch(query, label);
      }}
      candidate={{
        context: f.from === "search" ? "Search result" : "Suggestion",
        status: shownStatus,
        actions: (
          <>
            <ActionButton primary onClick={() => ed.addWithNotice(card, "main")}>
              + Add to mainboard
            </ActionButton>
            <ActionButton onClick={() => ed.addWithNotice(card, "maybe")}>+ Add to maybeboard</ActionButton>
            {card.can_be_commander && n("commander") === 0 && <ActionButton onClick={() => ed.addWithNotice(card, "commander")}>♛ Make commander</ActionButton>}
            <ActionButton onClick={() => ed.toggleDismissed(card)}>{dismissed.dismissed.has(id) ? "Bring back (not hidden)" : "Not for this deck"}</ActionButton>
          </>
        ),
      }}
    />
  );
}

export default function EditorSheets() {
  const ed = useEditor();
  if (ed.sheetLine) return <DeckCardSheet />;
  if (ed.found) return <FoundSheet />;
  return null;
}
