// Collection import (v2): names resolve through our database (cards rows must exist), printings through Scryfall
// by id (ManaBox, Archidekt) or set and collector number (Moxfield, plain lists). A printing that names a
// different card than the line's name is ignored, so the copies count as printing unknown.
import type { Api } from "@/api";
import { exportCollectionCsv, mergeImported, parseCollection, type ImportedCard, type OwnedChange, type OwnedRow, type OwnedTarget } from "@/core/deck/collection";
import { finishFor, infoOf } from "@/core/deck/collection-targets";
import type { CardSummary } from "@/core/deck/model";
import { fetchPrintingsById, fetchPrintingsByRef, printingRef } from "@/core/scryfall/printings";

export async function resolveImport(api: Api, parsed: ImportedCard[], progress: (message: string) => void) {
  progress("Looking up the cards…");
  const names = [...new Set(parsed.map((c) => c.name))];
  const found = new Map<string, string>();
  for (let i = 0; i < names.length; i += 500) {
    const { data, error } = await api.cards.resolveNames(names.slice(i, i + 500));
    if (error) throw new Error(`Couldn't look up the cards: ${error.message}`);
    for (const { input, card } of (data ?? []) as unknown as { input: string; card: CardSummary }[]) found.set(input.toLowerCase(), card.oracle_id);
  }

  const ids = parsed.flatMap((c) => (c.scryfallId ? [c.scryfallId] : []));
  const refs = parsed.flatMap((c) => (!c.scryfallId && c.set && c.number ? [{ set: c.set, number: c.number }] : []));
  if (ids.length || refs.length) progress(`Looking up ${ids.length + refs.length} printings on Scryfall…`);
  // A failed printing lookup still imports the cards, as printing unknown.
  const [byId, byRef] = await Promise.all([
    ids.length ? fetchPrintingsById(ids).catch(() => new Map()) : new Map(),
    refs.length ? fetchPrintingsByRef(refs).catch(() => new Map()) : new Map(),
  ]);

  let unknown = 0;
  let printed = 0;
  const rows: OwnedRow[] = [];
  for (const c of parsed) {
    const oracleId = found.get(c.name.toLowerCase());
    if (!oracleId) {
      unknown++;
      continue;
    }
    const hit = c.scryfallId ? byId.get(c.scryfallId) : c.set && c.number ? byRef.get(printingRef(c.set, c.number)) : undefined;
    const p = hit && hit.oracleId === oracleId ? hit.printing : null;
    if (p) printed += c.quantity;
    rows.push({
      oracle_id: oracleId,
      printing_id: p?.id ?? null,
      // The export's finish, unless the printing can't be that (an etched-only printing is never plain foil).
      finish: p ? (c.finish === "etched" && p.finishes.includes("etched") ? "etched" : finishFor(p, c.finish !== "nonfoil")) : c.finish,
      quantity: Math.min(9999, c.quantity),
      printing_info: p ? infoOf(p) : null,
    });
  }
  return { rows: mergeImported(rows), unknown, printed, copies: rows.reduce((n, r) => n + r.quantity, 0) };
}

/** Import from the Import box: Add to (or Replace) the collection, new copies going to `addTo`. Answers a message. */
export async function importCollection(p: {
  api: Api;
  text: string;
  mode: "add" | "replace";
  collection: { clear: () => Promise<string | null>; setMany: (c: OwnedChange[]) => Promise<string | null>; rowOf: (t: Pick<OwnedTarget, "oracle_id" | "printing_id" | "finish" | "location_id">) => OwnedRow | undefined };
  addTo: string | null;
  copies: number;
  setMessage: (m: string | null) => void;
}): Promise<string | null> {
  const { api, text, mode, collection, addTo, copies, setMessage } = p;
  const { cards: parsed, skipped } = parseCollection(text);
  if (parsed.length === 0) return "Nothing to import: paste a collection export or a list like “4 Lightning Bolt”.";
  if (mode === "replace" && !window.confirm(`Replace your whole collection (${copies} copies) with this import?`)) return null;
  try {
    const r = await resolveImport(api, parsed, setMessage);
    if (mode === "replace") {
      const failed = await collection.clear();
      if (failed) return failed;
    }
    setMessage("Saving…");
    const changes = r.rows.map((row) => ({ target: { ...row, location_id: addTo }, quantity: row.quantity + (mode === "add" ? (collection.rowOf({ ...row, location_id: addTo })?.quantity ?? 0) : 0) }));
    const failed = await collection.setMany(changes);
    if (failed) return failed;
    setMessage(null);
    return (
      `Imported ${r.copies} ${r.copies === 1 ? "copy" : "copies"}, ${r.printed} with their printing.` +
      (r.unknown ? ` ${r.unknown} name${r.unknown === 1 ? "" : "s"} not found.` : "") +
      (skipped ? ` ${skipped} line${skipped === 1 ? "" : "s"} skipped.` : "")
    );
  } catch (e) {
    return (e as Error).message;
  }
}

/** Downloads the collection as a Moxfield-style CSV. */
export function downloadCsv(rows: OwnedRow[], cards: Record<string, CardSummary>) {
  const url = URL.createObjectURL(new Blob([exportCollectionCsv(rows, (id) => cards[id]?.name)], { type: "text/csv" }));
  const a = document.createElement("a");
  a.href = url;
  a.download = "deck-genome-collection.csv";
  a.click();
  URL.revokeObjectURL(url);
}
