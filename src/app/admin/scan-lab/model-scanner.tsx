"use client";

// Scanner v0.1 on the phone (Nov 29, 2026): the trained recognizer (DINOv2 + head) and the corner finder, running in
// the browser. Hold a card in view: every frame gets a gold outline and a fingerprint, a few frames are averaged, and
// it beeps when it's sure (or shows its best guesses after 6 s). Tap the printing you really scanned: that scores the
// scan, and (when "Save as test capture" is on) uploads the frames with that label so they join the locked test on
// the laptop (scripts/pull-scan-captures.mjs). Logic in src/lib/scan/model/.

import { printingAt, printingImage, printingsOfArt, type CatalogPrinting } from "@/core/scan/model/catalog";
import { scannerBase } from "@/lib/scan/model/runtime";
import { MODEL_RESULTS_KEY, modelResultsText } from "@/core/scan/model/results";
import { searchCards, type Printing } from "@/lib/scan/pipeline";
import { fromCatalog, useModelScanner, type Truth } from "@/lib/scan/use-model-scanner";

const fromSearch = (p: Printing): Truth => ({ id: p.id, face: 0, oracleId: p.oracleId, name: p.name, set: p.set, number: p.number });

export function ModelScanner() {
  const { phase, videoRef, overlayRef, start, Object, loading, live, torch, toggleTorch, stop, lightNote, error, verdict, guess, cat, printStep, pictureGuess, chosen, setChosen, setFound, query, setQuery, found, save, setSave, foil, setFoil, sleeved, setSleeved, note, setNote, saving, record, startScanning, s, pct, results, setCopied, setTimeout, copied, setResults } = useModelScanner();

  return (
    <section className="panel mt-6 p-4">
      <h2 className="display text-xl">Scanner v0.1 (trained model)</h2>
      <p className="mt-1 text-sm opacity-75">
        Hold one card in view. The gold outline follows it; when it&apos;s sure it beeps and shows the card. Then tap the printing
        you really scanned. The first start downloads about 47 MB once (the phone keeps it).
      </p>

      <div className="relative mt-3 overflow-hidden rounded-lg bg-black" style={{ display: phase === "idle" || phase === "loading" ? "none" : "block" }}>
        <video ref={videoRef} playsInline muted className="block h-auto max-h-[60vh] w-full object-contain" />
        <canvas ref={overlayRef} className="pointer-events-none absolute inset-0 h-full w-full" />
      </div>

      {phase === "idle" && (
        <button className="btn btn-accent mt-3 min-h-12 w-full text-base" onClick={start}>
          Start scanner
        </button>
      )}
      {phase === "loading" && (
        <div className="mt-3 space-y-1 text-sm">
          <p>Loading the scanner…</p>
          {Object.entries(loading).map(([label, [done, total]]) => (
            <p key={label} className="opacity-75">
              {label}: {(done / 2 ** 20).toFixed(1)} of {(total / 2 ** 20).toFixed(1)} MB
            </p>
          ))}
        </div>
      )}
      {phase === "scanning" && (
        <div className="mt-2 flex items-center justify-between gap-3 text-sm">
          <span className="opacity-80">{live || "Starting…"}</span>
          {torch !== null && (
            <button className="btn min-h-11 shrink-0" onClick={toggleTorch}>
              Light {torch ? "off" : "on"}
            </button>
          )}
          <button className="btn min-h-11 shrink-0" onClick={stop}>
            Stop
          </button>
        </div>
      )}
      {lightNote && torch !== null && (
        <p className="mt-1 text-sm opacity-80" role="status">
          {lightNote}
        </p>
      )}
      {error && <p className="mt-2 text-sm text-red-400">{error}</p>}

      {phase === "result" && verdict && guess && cat && (
        <div className="mt-3">
          <p className={`text-sm font-semibold ${verdict.sure ? "text-green-400" : "text-amber-300"}`}>
            {verdict.sure ? "Sure" : "Not sure"}: {guess.name} ({guess.set.toUpperCase()} {guess.number}) · ahead by {verdict.gap.toFixed(3)} · {verdict.frames} frames
          </p>
          {printStep && (
            <p className="mt-1 text-sm opacity-80" role="status">
              {printStep.state === "running" && `Checking which of ${printStep.count} printings of this art it is…`}
              {printStep.state === "done" &&
                `Printing check: ${printStep.pick.set.toUpperCase()} ${printStep.pick.number} of ${printStep.count} printings (ahead by ${printStep.margin.toFixed(3)}, ${(printStep.ms / 1000).toFixed(1)} s)${
                  pictureGuess && printStep.pick.row !== pictureGuess.row ? `; the picture alone said ${pictureGuess.set.toUpperCase()} ${pictureGuess.number}` : ""
                }`}
              {printStep.state === "failed" && `Printing check failed: ${printStep.message}`}
            </p>
          )}
          <p className="mt-1 text-sm opacity-75">Tap the printing you scanned{chosen ? `: ${chosen.name} (${chosen.set.toUpperCase()} ${chosen.number})` : ""}.</p>

          <h3 className="eyebrow mt-3">Best guess and its other printings</h3>
          <Tiles rows={printingsOfArt(cat, verdict.hits[0].art, verdict.sims).slice(0, 12).map((r) => printingAt(cat, r))} chosen={chosen} onPick={(p) => setChosen(fromCatalog(p))} />
          <h3 className="eyebrow mt-3">Other cards it considered</h3>
          <Tiles rows={verdict.hits.slice(1, 6).map((h) => printingAt(cat, h.rows[0], h.score))} chosen={chosen} onPick={(p) => setChosen(fromCatalog(p))} />

          <form
            className="mt-3 flex gap-2"
            onSubmit={async (e) => {
              e.preventDefault();
              setFound(await searchCards(query).catch(() => []));
            }}
          >
            <input className="min-h-11 flex-1 rounded-md border border-white/20 bg-transparent px-3" placeholder="Not here? Type the name" value={query} onChange={(e) => setQuery(e.target.value)} />
            <button className="btn min-h-11">Find</button>
          </form>
          {found && (
            <div className="mt-2 grid grid-cols-3 gap-2 sm:grid-cols-5">
              {found.length === 0 && <p className="col-span-3 text-sm opacity-75">Nothing found.</p>}
              {found.map((p) => (
                <button key={p.id} className={`rounded-md p-1 text-left text-xs ${chosen?.id === p.id ? "ring-2 ring-[var(--color-accent,#d4a64a)]" : ""}`} onClick={() => setChosen(fromSearch(p))}>
                  <img src={p.image} alt={p.name} className="w-full rounded" />
                  {p.set.toUpperCase()} {p.number}
                </button>
              ))}
            </div>
          )}
          {found && found.length > 0 && <p className="mt-1 text-xs opacity-60">Search shows one printing per card; pick it, then fix the printing on the laptop if needed.</p>}

          <div className="mt-3 flex flex-wrap gap-x-4 gap-y-2 text-sm">
            <label className="flex min-h-11 items-center gap-2">
              <input
                type="checkbox"
                checked={save}
                onChange={(e) => {
                  setSave(e.target.checked);
                  localStorage.setItem("scan-lab:model-save", e.target.checked ? "1" : "0");
                }}
              />
              Save as test capture
            </label>
            <label className="flex min-h-11 items-center gap-2">
              <input type="checkbox" checked={foil} onChange={(e) => setFoil(e.target.checked)} /> Foil
            </label>
            <label className="flex min-h-11 items-center gap-2">
              <input type="checkbox" checked={sleeved} onChange={(e) => setSleeved(e.target.checked)} /> Sleeved
            </label>
          </div>
          <input className="mt-1 min-h-11 w-full rounded-md border border-white/20 bg-transparent px-3 text-sm" placeholder="Note (optional)" value={note} onChange={(e) => setNote(e.target.value)} />
          {saving && <p className="mt-2 text-sm opacity-80">{saving}</p>}
          <div className="mt-3 flex gap-2">
            <button className="btn btn-accent min-h-12 flex-1 text-base" disabled={!chosen} onClick={record}>
              {save ? "Save and scan next" : "Score and scan next"}
            </button>
            {torch !== null && (
              <button className="btn min-h-12" onClick={toggleTorch}>
                Light {torch ? "off" : "on"}
              </button>
            )}
            <button className="btn min-h-12" onClick={() => startScanning(true)}>
              Skip
            </button>
          </div>
        </div>
      )}

      <div className="mt-4 text-sm">
        <h3 className="eyebrow">This phone&apos;s results</h3>
        <p className="mt-1">
          {s.scans} scans · right card {pct(s.rightCard)} · right printing {pct(s.rightPrinting)} · sure on its own {pct(s.sure)}, of those wrong {s.sureWrong} · {s.saved} saved
          {s.scans ? ` · ${s.medianRunMs} ms a frame on ${results[results.length - 1].backend === "webgpu" ? "WebGPU" : "WebAssembly"}` : ""}
        </p>
        <div className="mt-2 flex gap-2">
          <button
            className="btn min-h-11"
            disabled={!results.length}
            onClick={async () => {
              await navigator.clipboard.writeText(modelResultsText(results)).catch(() => {});
              setCopied(true);
              setTimeout(() => setCopied(false), 1500);
            }}
          >
            {copied ? "Copied" : "Copy results"}
          </button>
          <button
            className="btn min-h-11"
            disabled={!results.length}
            onClick={() => {
              if (!confirm("Clear this phone's scanner v0.1 results? Saved test captures stay saved.")) return;
              setResults([]);
              localStorage.removeItem(MODEL_RESULTS_KEY);
            }}
          >
            Clear
          </button>
        </div>
        <p className="mt-3 text-xs opacity-60">
          Card recognition built on DINOv2 by Meta AI, <a className="underline" href={`${scannerBase()}LICENSE-DINOv2.txt`} target="_blank" rel="noreferrer">Apache License 2.0</a>. Card pictures from Scryfall.
        </p>
      </div>
    </section>
  );
}

function Tiles({ rows, chosen, onPick }: { rows: CatalogPrinting[]; chosen: Truth | null; onPick: (p: CatalogPrinting) => void }) {
  return (
    <div className="mt-1 grid grid-cols-3 gap-2 sm:grid-cols-6">
      {rows.map((p) => (
        <button
          key={`${p.id}-${p.face}`}
          className={`rounded-md p-1 text-left text-xs ${chosen?.id === p.id && chosen.face === p.face ? "ring-2 ring-[#d4a64a]" : ""}`}
          onClick={() => onPick(p)}
        >
          <img src={printingImage(p.id, p.face, "small")} alt={p.name} className="w-full rounded" loading="lazy" />
          <span className="block truncate">{p.name}</span>
          <span className="opacity-70">
            {p.set.toUpperCase()} {p.number}
            {p.lang !== "en" ? ` · ${p.lang}` : ""}
          </span>
        </button>
      ))}
    </div>
  );
}
