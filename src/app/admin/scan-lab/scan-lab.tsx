"use client";

// Card scanner experiment (Nov 21, 2026): camera with a card-shaped guide, one scan at a time, then David picks the
// printing he really scanned so every method gets scored. See src/lib/scan/ for the logic.

import { useScanLab } from "@/lib/scan/use-scan-lab";
import { ScanReview, Summary } from "./scan-lab-review";
import { IMAGES_KEY, dropImages, saveImages } from "@/lib/scan/lab-images";

export function ScanLab() {
  const { camera, size, capture, videoRef, busy, step, auto, liftRef, frames, locked, live, guide, torch, toggleTorch, stopCamera, startCamera, fromFile, setAuto, collectorRef, audioRef, quick, setQuick, url, setUrl, fromUrl, error, out, save, rows, setOut } = useScanLab();

  return (
    <div className="mt-6 space-y-6">
      <section className="panel p-4">
        <h2 className="display text-xl">1. Scan a card</h2>
        <ul className="mt-2 list-disc space-y-1 pl-5 text-sm opacity-80">
          <li>Lay the card on a plain surface that contrasts with its border (white paper for black-bordered cards).</li>
          <li>Hold the phone at whatever angle keeps your shadow off the card. When the gold outline sits on the card, tap. Good light, no glare across the bottom corner.</li>
          <li>Mix it up: foils, showcase and borderless, sleeved, old cards (before 2014), other languages.</li>
        </ul>

        <div
          className={`relative mx-auto mt-4 overflow-hidden rounded-lg bg-black ${camera === "on" ? "cursor-pointer" : ""}`}
          style={size ? { aspectRatio: `${size.w} / ${size.h}`, width: `min(100%, calc(70vh * ${size.w / size.h}))` } : { display: camera === "on" ? undefined : "none" }}
          onClick={() => {
            if (camera === "on") void capture();
          }}
          role={camera === "on" ? "button" : undefined}
          aria-label={camera === "on" ? "Take the photo" : undefined}
        >
          <video ref={videoRef} playsInline muted className="block h-full w-full" />
          {camera === "on" ? (
            <div className="pointer-events-none absolute inset-x-0 bottom-2 text-center text-sm font-semibold text-white" style={{ textShadow: "0 1px 3px #000" }}>
              {busy
                ? step
                : auto && liftRef.current
                  ? "Got it. Lift the card and put the next one down"
                  : auto && frames
                    ? `Auto scan: looking (${frames} frame${frames === 1 ? "" : "s"} so far)`
                    : locked
                  ? "Locked on the card: tap to scan"
                  : live
                    ? "Found the card: hold still a moment"
                    : "Point at the card; any angle is fine"}
            </div>
          ) : null}
          {live ? (
            // The card as found: a gold outline at the card's own angle, so a tilted phone is fine.
            <svg className="pointer-events-none absolute inset-0 h-full w-full" viewBox="0 0 1 1" preserveAspectRatio="none" aria-hidden>
              <polygon
                points={live.map(([x, y]) => `${x},${y}`).join(" ")}
                fill={locked ? "rgba(212,168,75,0.18)" : "rgba(212,168,75,0.06)"}
                stroke="var(--color-accent,#d4a84b)"
                strokeWidth={locked ? 4 : 2}
                strokeDasharray={locked ? undefined : "8 6"}
                vectorEffect="non-scaling-stroke"
                strokeLinejoin="round"
              />
            </svg>
          ) : guide && size ? (
            // No card found yet: a faint card shape to aim at.
            <div
              className="pointer-events-none absolute rounded-[4%] border-2 border-dashed border-white/60"
              style={{
                left: `${(guide.x / size.w) * 100}%`,
                top: `${(guide.y / size.h) * 100}%`,
                width: `${(guide.w / size.w) * 100}%`,
                height: `${(guide.h / size.h) * 100}%`,
              }}
            />
          ) : null}
        </div>

        <div className="mt-4 flex flex-wrap gap-3">
          {camera === "on" ? (
            <>
              <button type="button" className="btn btn-accent min-h-12 flex-1 text-lg" onClick={() => void capture()} disabled={busy}>
                {busy ? "Scanning…" : "Scan"}
              </button>
              {torch !== null ? (
                <button type="button" className="btn min-h-12" onClick={toggleTorch}>
                  Light {torch ? "off" : "on"}
                </button>
              ) : null}
              <button type="button" className="btn min-h-12" onClick={stopCamera}>
                Stop camera
              </button>
            </>
          ) : (
            <button type="button" className="btn btn-accent min-h-12 flex-1 text-lg" onClick={startCamera} disabled={camera === "starting"}>
              {camera === "starting" ? "Opening the camera…" : "Start camera"}
            </button>
          )}
          <label className="btn min-h-12 cursor-pointer">
            Use a photo
            <input
              type="file"
              accept="image/*"
              capture="environment"
              className="sr-only"
              disabled={busy}
              onChange={(e) => {
                void fromFile(e.target.files?.[0]);
                e.target.value = "";
              }}
            />
          </label>
        </div>
        <label className="mt-3 flex min-h-11 items-center gap-2 text-sm">
          <input
            type="checkbox"
            className="h-5 w-5"
            checked={auto}
            onChange={(e) => {
              setAuto(e.target.checked);
              localStorage.setItem("scan-lab:auto", e.target.checked ? "1" : "0");
              collectorRef.current?.reset();
              try {
                audioRef.current ??= new AudioContext();
                void audioRef.current.resume();
              } catch {
                // no beep
              }
            }}
          />
          <span>
            <b>Auto scan</b>: no tap. Hold the card in view; it collects video frames, stacks them into a cleaner picture and reads
            it, looking longer when it can&apos;t read it yet. Beeps when done.
          </span>
        </label>
        <label className="mt-3 flex min-h-11 items-center gap-2 text-sm">
          <input
            type="checkbox"
            className="h-5 w-5"
            checked={quick}
            onChange={(e) => {
              setQuick(e.target.checked);
              localStorage.setItem("scan-lab:quick", e.target.checked ? "1" : "0");
            }}
          />
          Fast capture: use the video picture instead of taking a full photo (quicker, but the corner print may be too small)
        </label>
        <details className="mt-3 text-sm">
          <summary className="cursor-pointer opacity-75">Test with an image link</summary>
          <div className="mt-2 flex gap-2">
            <input
              className="min-h-11 flex-1 rounded-md border border-foreground/20 bg-transparent px-3"
              placeholder="https://cards.scryfall.io/large/…"
              value={url}
              onChange={(e) => setUrl(e.target.value)}
              onKeyDown={(e) => e.key === "Enter" && void fromUrl()}
            />
            <button type="button" className="btn min-h-11" onClick={fromUrl} disabled={busy}>
              Scan it
            </button>
          </div>
        </details>

        {step ? <p className="mt-3 text-sm" role="status">{step}</p> : null}
        {error ? <p className="mt-3 text-sm text-red-400" role="alert">{error}</p> : null}
      </section>

      {out ? (
        <ScanReview
          key={out.n}
          out={out}
          onSave={(r) => {
            save([...rows, r]);
            void saveImages(r.at, out);
            setOut(null);
          }}
          onSkip={() => setOut(null)}
        />
      ) : null}

      <Summary
        rows={rows}
        onClear={() => {
          save([]);
          localStorage.removeItem(IMAGES_KEY);
        }}
        onUndo={() => {
          const last = rows[rows.length - 1];
          save(rows.slice(0, -1));
          if (last) dropImages([last.at]);
        }}
      />
    </div>
  );
}
