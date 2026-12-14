"use client";

// Fixing a scanned card's printing in the scanner's tray. The scanner only compares printings of the same artwork
// (at most 12), so a prerelease stamp or a surge foil could be missing from its list (David's friend, Dec 7, 2026).
// Any tray row opens this: the scanner's own candidates first, then every paper printing from Scryfall.

import { useEffect, useState } from "react";
import { printingImage } from "@/core/scan/model/catalog";
import { fetchPrintings } from "@/core/scryfall/printings";
import type { ChosenPrinting } from "@/core/deck/printing";
import type { Added, ScannedPrinting } from "@/lib/scan/use-card-scanner";
import { VariantLine } from "@/components/printing-variants";

export function PrintingFix({ row, onPick }: { row: Added; onPick: (p: ScannedPrinting) => void }) {
  const [all, setAll] = useState<ChosenPrinting[] | null>(null);
  const [next, setNext] = useState<string | null>(null);
  const [open, setOpen] = useState(!row.unsure);
  const [error, setError] = useState<string | null>(null);
  const oracleId = row.p.oracleId;

  useEffect(() => {
    if (!open) return;
    let live = true;
    fetchPrintings(oracleId)
      .then((page) => {
        if (!live) return;
        setAll(page.prints);
        setNext(page.next);
      })
      .catch((e: Error) => live && setError(`Couldn't load printings: ${e.message}`));
    return () => {
      live = false;
    };
  }, [open, oracleId]);

  const more = async () => {
    if (!next) return;
    try {
      const page = await fetchPrintings(oracleId, next);
      setAll((old) => [...(old ?? []), ...page.prints]);
      setNext(page.next);
    } catch (e) {
      setError(`Couldn't load more printings: ${(e as Error).message}`);
    }
  };

  const shown = new Set((row.unsure ?? []).map((p) => p.id));
  const rest: ScannedPrinting[] = (all ?? [])
    .filter((p) => !shown.has(p.id))
    .map((p) => ({ id: p.id, face: 0, oracleId, name: row.p.name, set: p.set, number: p.number, variants: p.variants }));
  const many = row.count > 1 ? ` (moves all ${row.count})` : "";

  return (
    <div className="mt-2">
      {row.unsure ? (
        <>
          <p className="text-xs text-amber-300">Not sure which printing this is. Tap the one you have{many}.</p>
          <PrintingTiles rows={row.unsure} onPick={onPick} current={row.p} />
        </>
      ) : (
        <p className="text-xs opacity-80">Tap the printing you have{many}.</p>
      )}
      {!open ? (
        <button type="button" className="btn mt-2 min-h-11 w-full text-sm" onClick={() => setOpen(true)}>
          Not here? Show every printing (prerelease, promos, surge foil…)
        </button>
      ) : (
        <>
          {error && <p className="mt-2 text-xs text-red-400">{error}</p>}
          {!all && !error && <p className="mt-2 text-xs opacity-70">Loading every printing…</p>}
          {rest.length > 0 && <PrintingTiles rows={rest} onPick={onPick} current={row.p} />}
          {next && (
            <button type="button" className="btn mt-2 min-h-11 w-full text-sm" onClick={() => void more()}>
              Show more printings
            </button>
          )}
        </>
      )}
    </div>
  );
}

/** Printings as small card pictures; the whole tile is the tap target. */
export function PrintingTiles({ rows, onPick, current }: { rows: ScannedPrinting[]; onPick: (p: ScannedPrinting) => void; current?: ScannedPrinting }) {
  return (
    <div className="mt-1 grid grid-cols-3 gap-2 sm:grid-cols-6">
      {rows.map((p) => (
        <button
          key={`${p.id}-${p.face}`}
          type="button"
          className={`rounded-md p-1 text-left text-xs hover:bg-white/5 ${current && current.id === p.id && current.face === p.face ? "ring-2 ring-accent" : ""}`}
          onClick={() => onPick(p)}
        >
          <img src={printingImage(p.id, p.face, "small")} alt={p.name} className="w-full rounded" loading="lazy" />
          <span className="block truncate">{p.name}</span>
          <span className="opacity-70">
            {p.set.toUpperCase()} {p.number}
          </span>
          <VariantLine p={p} />
        </button>
      ))}
    </div>
  );
}
