"use client";

// Clicking cards, selecting several and the bulk bar's edits, stepping through the card sheet, dropping a card on a
// role, the scanner's adds and the collection box (refactor M5a). Also the editor's keyboard shortcuts.
import { useEffect } from "react";
import {
  applyChange,
  entryKey,
  planBulk,
  planCategory,
  planMove,
  planSetQuantity,
  planTagCards,
  BOARD_LABELS,
  type Board,
  type CardSummary,
  type DeckLine,
  type Plan,
} from "@/core/deck/model";
import { printingPrice, type ChosenPrinting } from "@/core/deck/printing";
import { planScanAdd, planScanUndo } from "@/core/deck/scan-adds";
import { isFoilFinish, ownedCopies } from "@/core/deck/collection";
import { finishFor, infoOf, markOwnedChanges, shownParts, targetFor, type ShownPart } from "@/core/deck/collection-targets";
import type { MyTag } from "@/core/tags/my-tags";
import type { ScanOutcome } from "@/components/card-scanner";
import type { DeckStore } from "./store";
import type { EditorUi } from "./ui";
import type { EditorSettings } from "./settings";
import type { EditorData } from "./data";
import type { EditorActions } from "./actions";
import type { EditorProps } from "./types";

const plural = (n: number) => (n === 1 ? "1 card" : `${n} cards`);

export function useEditorSelection(props: EditorProps, store: DeckStore, ui: EditorUi, set: EditorSettings, data: EditorData, act: EditorActions) {
  const { readOnly, userId } = props;
  const { run, say, flash } = store;
  const { entries, cards, categories, tagCards } = store.state;
  const { order, roles, mainLines } = data;
  const { selecting, setSelecting, setSelected, anchor } = ui;
  const { collection, splits } = set;

  /**
   * A click on a card. While selecting (or with Ctrl/Cmd) it toggles the card; Shift selects everything between
   * the last clicked card and this one, in screen order. Otherwise it opens the card sheet.
   */
  const clickLine = (l: DeckLine, e?: React.MouseEvent) => {
    const key = entryKey(l.board, l.card.oracle_id);
    if (readOnly || !(selecting || e?.shiftKey || e?.ctrlKey || e?.metaKey)) return act.openLine(l);
    e?.preventDefault();
    setSelecting(true);
    const keys = order.map((o) => entryKey(o.board, o.card.oracle_id));
    if (e?.shiftKey && anchor.current && keys.includes(anchor.current)) {
      const [a, b] = [keys.indexOf(anchor.current), keys.indexOf(key)].sort((x, y) => x - y);
      setSelected((s) => new Set([...s, ...keys.slice(a, b + 1)]));
    } else {
      setSelected((s) => {
        const next = new Set(s);
        if (next.has(key)) next.delete(key);
        else next.add(key);
        return next;
      });
    }
    anchor.current = key;
  };
  // Select all leaves the commander and companion alone, so bulk removal can't take them by accident.
  const selectable = order.filter((o) => o.board === "main" || o.board === "maybe");
  const selectedLines = selecting ? order.filter((o) => ui.selected.has(entryKey(o.board, o.card.oracle_id))) : [];
  /** Runs a bulk plan and says what happened, including cards that were skipped and why. */
  const runBulk = (r: { plan: Plan; done: number; skipped: string[] }) => {
    if (!r.plan.ok) {
      say(r.plan.reason);
      return null;
    }
    run(r.plan);
    const skip = r.skipped.length ? ` Skipped ${r.skipped.length}: ${r.skipped[0]}${r.skipped.length > 1 ? " …" : ""}` : "";
    say(`${r.plan.change.label}.${skip} Ctrl+Z undoes it.`);
    return r.plan.change;
  };
  /** Bulk "Mark owned" (collection, v2): tops your collection up to every selected copy, in the printing shown. */
  const bulkMarkOwned = async () => {
    const rows = selectedLines.map((l) => ({ oracleId: l.card.oracle_id, parts: shownParts(l, splits, cards[l.card.oracle_id]) }));
    try {
      const changes = await markOwnedChanges(collection.owned, rows);
      if (!changes.length) return say("You already own all of these, in the printings shown.");
      const copies = changes.reduce((n, c) => n + c.quantity - (collection.rowOf(c.target)?.quantity ?? 0), 0);
      const failed = await collection.setMany(changes);
      say(failed ?? `Added ${copies === 1 ? "1 copy" : `${copies} copies`} to your collection.`);
    } catch (e) {
      say(`Couldn't look up those printings on Scryfall: ${(e as Error).message}`);
    }
  };
  const bulkMoveNow = (to: Board) => {
    const change = runBulk(
      planBulk(entries, selectedLines, (e, l) => planMove(e, l.card, l.board, to), (n) => `Moved ${plural(n)} to the ${BOARD_LABELS[to].toLowerCase()}`),
    );
    if (!change) return;
    // Keep the moved cards selected on their new board.
    const after = applyChange(entries, change);
    setSelected(
      new Set(selectedLines.map((l) => (after[entryKey(to, l.card.oracle_id)] ? entryKey(to, l.card.oracle_id) : entryKey(l.board, l.card.oracle_id)))),
    );
  };
  const bulkMove = (to: Board) => {
    const planned = planBulk(entries, selectedLines, (e, l) => planMove(e, l.card, l.board, to), () => "");
    act.guardRemoval(planned.plan, () => bulkMoveNow(to));
  };
  const bulkCopies = (n: number) =>
    runBulk(
      planBulk(
        entries,
        selectedLines.filter((l) => l.card.max_copies > 1),
        (e, l) => planSetQuantity(e, l.card, l.board, n),
        (done) => `Set ${plural(done)} to ${n} ${n === 1 ? "copy" : "copies"}`,
      ),
    );
  const bulkRemove = () => {
    const planned = planBulk(entries, selectedLines, (e, l) => planSetQuantity(e, l.card, l.board, 0), (n) => `Removed ${plural(n)}`);
    act.guardRemoval(planned.plan, () => {
      if (runBulk(planned)) setSelected(new Set());
    });
  };
  const bulkTag = (t: MyTag, on: boolean) => {
    const unique = [...new Map(selectedLines.map((l) => [l.card.oracle_id, l.card])).values()];
    const plan = planTagCards(tagCards, t.id, t.name, unique, on);
    if (!plan.ok) say(on ? `All selected cards already have "${t.name}".` : `None of the selected cards have "${t.name}".`);
    else if (run(plan)) say(`${plan.change.label}. Ctrl+Z undoes it.`);
  };
  const step = (by: number) => {
    if (!order.length || data.sheetIndex < 0) return;
    act.openLine(order[(data.sheetIndex + by + order.length) % order.length]);
  };

  /**
   * Drag-to-category (Group by Role, desktop): dropping a mainboard card on a role group puts it there. Dropping
   * it on the group its tags already give it clears the override; "Other" means no role.
   */
  const dropOnRole = (ref: { oracle_id: string; board: string }, sectionKey: string) => {
    const line = mainLines.find((l) => l.card.oracle_id === ref.oracle_id);
    if (!line) return;
    const groupKey = sectionKey.replace(/^main:/, "").split("/")[0];
    const target = groupKey === "other" ? "none" : groupKey;
    if (target !== "none" && !roles.some((r) => r.key === target)) return;
    const auto = data.roleKeysOf(line.card);
    const autoGroup = auto.find((k) => k !== "lands") ?? auto[0] ?? "none";
    const to = target === autoGroup ? null : target;
    const name = to === "none" ? "no role" : (roles.find((r) => r.key === to)?.name ?? "automatic");
    if (run(planCategory(categories, line.card, "main", to, name)))
      say(to ? `Put ${line.card.name} in ${name}. Ctrl+Z undoes it.` : `${line.card.name} is back to automatic.`);
  };

  // The scanner adds one card at a time from async code, so it plans from the deck as of the last edit (nowRef,
  // current before the screen redraws) and runs through a ref. Each copy keeps its scanned printing (a later copy in
  // another printing goes into the row's mixed copies), and its takeback is one copy less on the deck as it is then,
  // from that same printing (Dec 12, 2026: a stale count once took two Mountains out).
  const { nowRef, runRef } = store;
  const addScanned = (card: CardSummary, board: Board, printing: ChosenPrinting | undefined): ScanOutcome => {
    const plan = planScanAdd(nowRef.current, card, board, printing);
    if (!plan.ok) return { ok: false, reason: plan.reason };
    if (!runRef.current(plan, card)) return { ok: false, reason: `Couldn't add ${card.name}.` };
    flash(card.oracle_id);
    const where = printing ? ` (${printing.set.toUpperCase()} ${printing.number}${printing.foil ? ", foil" : ""})` : "";
    return {
      ok: true,
      label: `${card.name}${where} to the ${BOARD_LABELS[board].toLowerCase()}`,
      price: (printing ? printingPrice(printing) : null) ?? card.price_usd,
      undo: async () => {
        const back = planScanUndo(nowRef.current, card, board, printing);
        if (!back.ok) return null;
        return runRef.current(back, card) ? null : `Couldn't take ${card.name} back out.`;
      },
    };
  };
  const scanToCollection = async (card: CardSummary, printing: ChosenPrinting | undefined) => {
    const target = printing
      ? { oracle_id: card.oracle_id, printing_id: printing.id, finish: finishFor(printing, printing.foil), printing_info: infoOf(printing), location_id: null }
      : { oracle_id: card.oracle_id, printing_id: null, finish: "nonfoil" as const, printing_info: null, location_id: null };
    const failed = await collection.add(target, 1);
    return failed ? { error: failed } : { undo: () => collection.add(target, -1) };
  };

  /** The card sheet's collection box for one printing of a card (a deck row's, or a search result's default). */
  const collectionBox = (id: string, part: ShownPart) => {
    if (!userId || !collection.loaded) return undefined;
    const mine = collection.owned.get(id) ?? [];
    const isShown = (r: (typeof mine)[number]) => !!part.printingId && r.printing_id === part.printingId && isFoilFinish(r.finish) === part.foil;
    const p = part.printing;
    return {
      exact: mine.filter(isShown).reduce((n, r) => n + r.quantity, 0),
      total: ownedCopies(collection.owned, id),
      shownLabel: (() => {
        const info = p ?? mine.find(isShown)?.printing_info;
        return info ? `${info.set_name} #${info.number}${part.foil ? ", foil" : ""}` : "The printing shown";
      })(),
      others: mine
        .filter((r) => !isShown(r))
        .map((r) => ({
          quantity: r.quantity,
          label: `${r.printing_info ? `${r.printing_info.set.toUpperCase()} #${r.printing_info.number}` : "printing unknown"}${r.finish === "nonfoil" ? "" : ` ${r.finish}`}`,
        })),
      onAdd: async (delta: number) => {
        try {
          const target = await targetFor(id, part);
          if (!target) return say("Couldn't tell which printing this is.");
          const failed = await collection.add(target, delta);
          if (failed) say(failed);
        } catch (e) {
          say(`Couldn't look up this printing on Scryfall: ${(e as Error).message}`);
        }
      },
    };
  };

  // Keyboard: Ctrl+Z undo, Ctrl+Shift+Z or Ctrl+Y redo, "/" jumps to quick add.
  // Skipped while typing in a text box, so Ctrl+Z there still undoes typing.
  const { undo, redo } = store;
  const { panel, setPanel, sheet, found, stopSelecting, quickAdd } = ui;
  useEffect(() => {
    if (readOnly) return;
    function onKey(e: KeyboardEvent) {
      const el = e.target as HTMLElement;
      const typing = el.tagName === "INPUT" || el.tagName === "TEXTAREA" || el.tagName === "SELECT" || el.isContentEditable;
      const mod = e.ctrlKey || e.metaKey;
      // An empty box has no typing to undo (quick add keeps focus after adding), so the shortcut means the deck.
      const blank = el instanceof HTMLInputElement && el.value === "";
      if (e.key === "Escape" && (panel === "search" || panel === "suggest") && !sheet && !found) {
        setPanel(null);
      } else if (e.key === "Escape" && selecting && !typing) {
        stopSelecting();
      } else if (e.key === "/" && !typing) {
        e.preventDefault();
        quickAdd.current?.focus();
      } else if (mod && (!typing || blank) && e.key.toLowerCase() === "z") {
        e.preventDefault();
        if (e.shiftKey) redo();
        else undo();
      } else if (mod && (!typing || blank) && e.key.toLowerCase() === "y") {
        e.preventDefault();
        redo();
      }
    }
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [readOnly, undo, redo, selecting, stopSelecting, panel, setPanel, sheet, found, quickAdd]);

  return {
    clickLine,
    selectable,
    selectedLines,
    bulkMarkOwned,
    bulkMove,
    bulkCopies,
    bulkRemove,
    bulkTag,
    step,
    dropOnRole,
    addScanned,
    scanToCollection,
    collectionBox,
  };
}

export type EditorSelection = ReturnType<typeof useEditorSelection>;
