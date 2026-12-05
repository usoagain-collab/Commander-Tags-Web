"use client";

// Scan cards from the Collection page (Nov 30, 2026): first "Where do these cards go?" (Unsorted, one of your
// binders, a new binder, or a new deck), then the shared camera view. A new deck is made on the server and opens
// with its scanner already running (`?scan=collection`, which also turns on "Also add to my collection").

import { useState } from "react";
import { CardScanner, type ScannedPrinting, type ScanOutcome } from "@/components/card-scanner";
import { browserApi } from "@/api/browser";
import { resolveDrop } from "@/lib/drop/resolve";
import { finishFor, infoOf } from "@/core/deck/collection-targets";
import { foilFor, printingPrice } from "@/core/deck/printing";
import { LOCATION_KINDS, locationNameProblem, NAME_MAX, type CollectionLocation, type LocationKind } from "@/core/deck/locations";
import type { CardSummary } from "@/core/deck/model";
import type { OwnedTarget } from "@/core/deck/collection";
import { createDeck } from "@/app/decks/actions";
import { GlassOverlay } from "@/app/decks/[id]/glass-overlay";
import { Camera } from "@/components/icons/camera";

type Step = { kind: "ask" } | { kind: "scan"; to: string | null };

export function ScanCards({
  locations,
  startIn,
  createLocation,
  add,
  onCard,
  onClose,
}: {
  locations: CollectionLocation[];
  /** The binder open on the page (null = Unsorted or All), picked first. */
  startIn: string | null;
  createLocation: (name: string, kind: LocationKind) => Promise<CollectionLocation | string>;
  /** Adds (or with -1 takes back) one copy; returns why it failed, or null. */
  add: (target: OwnedTarget, delta: number) => Promise<string | null>;
  /** Tells the page about a card it may not have details for yet. */
  onCard: (card: CardSummary) => void;
  /** `into`: the binder the cards went to, once scanning began there. */
  onClose: (into?: string | null) => void;
}) {
  const api = browserApi();
  const [step, setStep] = useState<Step>({ kind: "ask" });
  const [picked, setPicked] = useState<string | null>(startIn);
  const [mode, setMode] = useState<"place" | "binder" | "deck">("place");
  const [name, setName] = useState("");
  const [kind, setKind] = useState<LocationKind>("binder");
  const [problem, setProblem] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  if (step.kind === "scan") {
    const placeName = step.to ? (locations.find((l) => l.id === step.to)?.name ?? "your binder") : "Unsorted";
    const scanAdd = async (p: ScannedPrinting, foil: boolean): Promise<ScanOutcome> => {
      const r = await resolveDrop({ scryfallId: p.id }, api);
      if (!r.ok) return { ok: false, reason: r.reason };
      onCard(r.card);
      const printing = r.printing ? { ...r.printing, foil: foilFor(r.printing.finishes, foil) } : null;
      const target: OwnedTarget = printing
        ? { oracle_id: r.card.oracle_id, printing_id: printing.id, finish: finishFor(printing, printing.foil), printing_info: infoOf(printing), location_id: step.to }
        : { oracle_id: r.card.oracle_id, printing_id: null, finish: "nonfoil", printing_info: null, location_id: step.to };
      const failed = await add(target, 1);
      if (failed) return { ok: false, reason: failed };
      const where = printing ? ` (${printing.set.toUpperCase()} ${printing.number}${target.finish === "nonfoil" ? "" : `, ${target.finish}`})` : "";
      return { ok: true, label: `${r.card.name}${where}`, price: (printing ? printingPrice(printing) : null) ?? r.card.price_usd, undo: () => add(target, -1) };
    };
    return <CardScanner title={`Scanning into ${placeName}`} onAdd={scanAdd} onClose={() => onClose(step.to)} />;
  }

  const go = async () => {
    setProblem(null);
    if (mode === "place") return setStep({ kind: "scan", to: picked });
    const clean = name.trim();
    if (mode === "binder") {
      const bad = locationNameProblem(clean, locations);
      if (bad) return setProblem(bad);
      setBusy(true);
      const made = await createLocation(clean, kind);
      setBusy(false);
      if (typeof made === "string") return setProblem(made);
      setStep({ kind: "scan", to: made.id });
    }
  };

  const choice = (on: boolean) => `btn min-h-12 justify-start text-left ${on ? "border-accent" : ""}`;

  return (
    <GlassOverlay label="Scan cards" paused={false} onClose={() => onClose()}>
      <div className="panel mx-auto mt-[8vh] max-w-lg p-5">
        <p className="eyebrow">Card scanner · beta</p>
        <h2 className="display text-2xl">Where do these cards go?</h2>
        <div className="mt-4 grid gap-2">
          <button type="button" aria-pressed={mode === "place" && picked === null} className={choice(mode === "place" && picked === null)} onClick={() => (setMode("place"), setPicked(null))}>
            Unsorted
          </button>
          {locations.map((l) => (
            <button key={l.id} type="button" aria-pressed={mode === "place" && picked === l.id} className={choice(mode === "place" && picked === l.id)} onClick={() => (setMode("place"), setPicked(l.id))}>
              {LOCATION_KINDS[l.kind].icon} {l.name}
            </button>
          ))}
          <button type="button" aria-pressed={mode === "binder"} className={choice(mode === "binder")} onClick={() => setMode("binder")}>
            ＋ New binder or box
          </button>
          <button type="button" aria-pressed={mode === "deck"} className={choice(mode === "deck")} onClick={() => setMode("deck")}>
            ＋ New deck
          </button>
        </div>

        {mode === "binder" && (
          <div className="mt-3 flex flex-wrap gap-2">
            <input
              autoFocus
              className="min-h-11 min-w-0 flex-1 rounded-md border border-white/20 bg-transparent px-3"
              placeholder="Name, e.g. Trade binder"
              aria-label="Binder or box name"
              maxLength={NAME_MAX}
              value={name}
              onChange={(e) => setName(e.target.value)}
            />
            <select aria-label="Kind" className="min-h-11 rounded-md border border-white/20 bg-background px-2" value={kind} onChange={(e) => setKind(e.target.value as LocationKind)}>
              {(Object.keys(LOCATION_KINDS) as LocationKind[]).map((k) => (
                <option key={k} value={k}>
                  {LOCATION_KINDS[k].label}
                </option>
              ))}
            </select>
          </div>
        )}

        {mode === "deck" ? (
          <form action={createDeck} onSubmit={() => setBusy(true)} className="mt-3">
            <input type="hidden" name="scan" value="collection" />
            <input
              autoFocus
              name="name"
              className="min-h-11 w-full rounded-md border border-white/20 bg-transparent px-3"
              placeholder="Deck name"
              aria-label="Deck name"
              maxLength={120}
              value={name}
              onChange={(e) => setName(e.target.value)}
            />
            <p className="mt-2 text-sm opacity-75">The deck opens with the scanner on. Scanned cards go into the deck and, unless you turn it off there, into your collection too.</p>
            <div className="mt-4 flex gap-2">
              <button type="submit" disabled={busy} className="btn btn-accent min-h-12 flex-1 text-base">
                {busy ? "Making the deck…" : "Make the deck and scan"}
              </button>
              <button type="button" className="btn min-h-12" onClick={() => onClose()}>
                Cancel
              </button>
            </div>
          </form>
        ) : (
          <div className="mt-4 flex gap-2">
            <button type="button" disabled={busy} className="btn btn-accent min-h-12 flex-1 text-base" onClick={() => void go()}>
              {!busy && <Camera size={18} aria-hidden />}
              {busy ? "Saving…" : "Start scanning"}
            </button>
            <button type="button" className="btn min-h-12" onClick={() => onClose()}>
              Cancel
            </button>
          </div>
        )}
        {problem && <p className="mt-2 text-sm text-red-400">{problem}</p>}
      </div>
    </GlassOverlay>
  );
}
