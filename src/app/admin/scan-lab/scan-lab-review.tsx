"use client";

// Scan lab: reviewing results, the summary and the picture gallery (split from scan-lab.tsx, refactor M5a).
import { useState } from "react";
import { pct, resultsText, summarize, type LabResult } from "@/core/scan/lab-results";
import { cardByName, loadImage, printingKey, printingsOf, rank, searchCards, type Printing, type Ranked } from "@/lib/scan/pipeline";
import { type ReviewInput } from "@/lib/scan/use-scan-lab";
import { readImages } from "@/lib/scan/lab-images";

export const FOUND_BY: Record<string, string> = {
  tracked: "the live outline, frame by frame",
  edges: "its four edges",
  outline: "its outline",
  live: "the gold outline (the photo's own edges weren't clear)",
  turned: "a turned rectangle (rough)",
  box: "plain edge finding (rough)",
  whole: "nothing: the whole picture was used",
};

export const stepsText = (t: Record<string, number>) =>
  ["collect", "photo", "find", "prepare", "name", "corner", "lookup", "pictures"]
    .filter((k) => typeof t[k] === "number")
    .map((k) => `${k} ${t[k]}`)
    .join(" · ");

export function ScanReview({ out, onSave, onSkip }: { out: ReviewInput; onSave: (r: LabResult) => void; onSkip: () => void }) {
  const [candidates, setCandidates] = useState<Ranked[]>(out.candidates);
  const [artOrder, setArtOrder] = useState<string[]>(out.artOrder);
  const lineKey = out.linePrinting ? printingKey(out.linePrinting) : null;
  const [pick, setPick] = useState<string | null>(
    lineKey && out.candidates.some((c) => printingKey(c) === lineKey) ? lineKey : out.candidates[0] ? printingKey(out.candidates[0]) : null,
  );
  const [lang, setLang] = useState(out.line.lang ?? out.linePrinting?.lang ?? "en");
  const [foil, setFoil] = useState(false);
  const [sleeved, setSleeved] = useState(() => localStorage.getItem("scan-lab:sleeved") === "1");
  const [note, setNote] = useState("");
  const [name, setName] = useState("");
  const [looking, setLooking] = useState(false);
  const [lookError, setLookError] = useState<string | null>(null);
  const [choices, setChoices] = useState<Printing[]>([]);
  const [showAll, setShowAll] = useState(false);

  const pickCard = async (oracleId: string) => {
    const ranked = await rank(out.prints, await printingsOf(oracleId));
    setCandidates(ranked.candidates);
    setArtOrder(ranked.artOrder);
    setPick(ranked.candidates[0] ? printingKey(ranked.candidates[0]) : null);
    setChoices([]);
  };

  // One clear match goes straight to its printings; a name that fits many cards ("Worf") lists them to tap.
  const wrongCard = async () => {
    setLooking(true);
    setLookError(null);
    setChoices([]);
    try {
      const card = await cardByName(name);
      if (card) return await pickCard(card.oracleId);
      const found = await searchCards(name);
      if (!found.length) setLookError("Scryfall didn't find that name.");
      else if (found.length === 1) await pickCard(found[0].oracleId);
      else setChoices(found);
    } catch (e) {
      setLookError(e instanceof Error ? e.message : "The lookup failed.");
    } finally {
      setLooking(false);
    }
  };

  const chosen = candidates.find((c) => printingKey(c) === pick) ?? null;
  const cardRank = pick ? candidates.findIndex((c) => printingKey(c) === pick) + 1 || null : null;
  const artRank = pick ? artOrder.indexOf(pick) + 1 || null : null;

  const submit = () => {
    if (!chosen) return;
    localStorage.setItem("scan-lab:sleeved", sleeved ? "1" : "0");
    onSave({
      at: new Date().toISOString(),
      source: out.source,
      trueName: chosen.name,
      truePrinting: printingKey(chosen),
      trueSet: chosen.set,
      trueNumber: chosen.number,
      trueLang: lang,
      foil,
      sleeved,
      note: note.trim(),
      nameRead: out.nameRead,
      nameMatch: out.nameMatch?.name ?? null,
      lineRead: out.lineRead,
      lineSet: out.line.set,
      lineNumber: out.line.number,
      lineLang: out.line.lang,
      foilMark: out.line.foilMark,
      nameVia: out.nameVia,
      linePrinting: lineKey,
      lineDisagrees: out.disagree,
      lineFix: out.lineFixedFrom,
      candidates: candidates.length,
      cardRank,
      artRank,
      ms: out.ms,
      totalMs: out.totalMs,
      steps: stepsText(out.timing),
      foundBy: out.foundBy,
      size: out.size,
      frames: out.frames,
    });
  };

  const bestPicture = candidates[0] ? printingKey(candidates[0]) : null;

  return (
    <section className="panel p-4">
      <h2 className="display text-xl">2. What it found</h2>
      <div className="mt-3 grid gap-4 sm:grid-cols-[10rem_1fr]">
        <img src={out.cardImage} alt="The scanned card, straightened" className="w-40 rounded-md" />
        <div className="space-y-3 text-sm">
          <div>
            <div className="opacity-75">Name, as read</div>
            <img src={out.nameImage} alt="" className="mt-1 max-h-10 max-w-full rounded bg-white" />
            <div className="mt-1">
              “{out.nameRead || "nothing"}” → <b>{out.nameMatch?.name ?? "no match"}</b>
              {out.nameVia === "closest" ? <span className="opacity-75"> (closest name in the full list)</span> : null}
            </div>
          </div>
          <div>
            <div className="opacity-75">Bottom-left corner, as read</div>
            <img src={out.lineImage} alt="" className="mt-1 max-h-14 max-w-full rounded bg-white" />
            <div className="mt-1 whitespace-pre-wrap">“{out.lineRead || "nothing"}”</div>
            <div className="mt-1">
              Set <b>{out.line.set ?? "?"}</b> · number <b>{out.line.number ?? "?"}</b> · language <b>{out.line.lang ?? "?"}</b> · mark{" "}
              <b>{out.line.foilMark === "star" ? "★ (foil?)" : out.line.foilMark === "dot" ? "• (nonfoil?)" : "?"}</b>
            </div>
            <div className="mt-1">
              → <b>{out.linePrinting ? `${out.linePrinting.name} (${out.linePrinting.setName} #${out.linePrinting.number})` : "no printing found"}</b>
              {out.lineFixedFrom && out.linePrinting ? (
                <span className="opacity-75">
                  {" "}
                  (corner read as {out.lineFixedFrom.toUpperCase()}, corrected using the name and the picture)
                </span>
              ) : null}
            </div>
          </div>
          {out.disagree ? <div className="text-amber-400">The name and the corner point at different cards, so the name won.</div> : null}
          <div className="opacity-75">
            Card found by {FOUND_BY[out.foundBy] ?? out.foundBy} · {out.size} px
            {out.frames ? ` · ${out.frames} video frames stacked` : ""}
          </div>
          <div className="opacity-75">
            {(out.totalMs / 1000).toFixed(1)} s {out.source === "auto" ? "from the first frame" : "from the tap"} ({stepsText(out.timing)} ms; the name and the corner are read at the same time)
          </div>
        </div>
      </div>

      <h3 className="mt-5 font-semibold">Which printing did you scan?</h3>
      <p className="text-sm opacity-75">
        Sorted by picture match, best first. “Corner” = what the small print pointed to; “Picture” = the best picture match.
      </p>
      {candidates.length ? (
        <div className="mt-3 grid grid-cols-3 gap-2 sm:grid-cols-5">
          {(showAll ? candidates : candidates.filter((c, i) => i < 24 || printingKey(c) === pick || printingKey(c) === lineKey)).map((c) => {
            const key = printingKey(c);
            const on = key === pick;
            return (
              <button
                key={c.id}
                type="button"
                onClick={() => setPick(key)}
                className={`rounded-md p-1 text-left text-xs ${on ? "outline outline-2 outline-[var(--color-accent,#d4a84b)]" : "opacity-80"}`}
                aria-pressed={on}
              >
                <img src={c.image} alt={`${c.name}, ${c.setName} #${c.number}`} className="w-full rounded" loading="lazy" />
                <div className="mt-1 font-semibold uppercase">
                  {c.set} #{c.number}
                </div>
                <div className="truncate opacity-75">{c.setName}</div>
                <div className="flex flex-wrap gap-1">
                  {key === lineKey ? <span className="rounded bg-blue-500/30 px-1">Corner</span> : null}
                  {key === bestPicture ? <span className="rounded bg-green-500/30 px-1">Picture</span> : null}
                </div>
              </button>
            );
          })}
        </div>
      ) : null}
      {candidates.length > 24 && !showAll ? (
        <button type="button" className="btn mt-3 min-h-11 w-full" onClick={() => setShowAll(true)}>
          Show all {candidates.length} printings
        </button>
      ) : null}
      {!candidates.length ? (
        <p className="mt-2 text-sm text-amber-400">No card found to compare with. Type its name below.</p>
      ) : null}

      <div className="mt-4 flex gap-2">
        <input
          className="min-h-11 flex-1 rounded-md border border-foreground/20 bg-transparent px-3 text-sm"
          placeholder="Wrong card? Type its name"
          value={name}
          onChange={(e) => setName(e.target.value)}
          onKeyDown={(e) => e.key === "Enter" && void wrongCard()}
        />
        <button type="button" className="btn min-h-11" onClick={wrongCard} disabled={looking || !name.trim()}>
          {looking ? "Looking…" : "Find"}
        </button>
      </div>
      {lookError ? <p className="mt-1 text-sm text-red-400">{lookError}</p> : null}
      {choices.length ? (
        <div className="mt-3">
          <p className="text-sm opacity-75">Which card is it?</p>
          <div className="mt-2 grid grid-cols-3 gap-2 sm:grid-cols-5">
            {choices.map((c) => (
              <button key={c.id} type="button" className="rounded-md p-1 text-left text-xs" onClick={() => void pickCard(c.oracleId)}>
                <img src={c.image} alt={c.name} className="w-full rounded" loading="lazy" />
                <div className="mt-1 truncate">{c.flavorName ?? c.name}</div>
              </button>
            ))}
          </div>
        </div>
      ) : null}

      <div className="mt-4 grid gap-3 text-sm sm:grid-cols-3">
        <label className="flex min-h-11 items-center gap-2">
          <input type="checkbox" className="h-5 w-5" checked={foil} onChange={(e) => setFoil(e.target.checked)} /> It&apos;s a foil
        </label>
        <label className="flex min-h-11 items-center gap-2">
          <input type="checkbox" className="h-5 w-5" checked={sleeved} onChange={(e) => setSleeved(e.target.checked)} /> In a sleeve
        </label>
        <label className="flex min-h-11 items-center gap-2">
          Language
          <select className="min-h-11 flex-1 rounded-md border border-foreground/20 bg-transparent px-2" value={lang} onChange={(e) => setLang(e.target.value)}>
            {LANGS.map(([code, label]) => (
              <option key={code} value={code}>
                {label}
              </option>
            ))}
          </select>
        </label>
      </div>
      <input
        className="mt-3 min-h-11 w-full rounded-md border border-foreground/20 bg-transparent px-3 text-sm"
        placeholder="Note (optional): glare, blurry, odd frame…"
        value={note}
        onChange={(e) => setNote(e.target.value)}
      />
      <div className="mt-4 flex gap-3">
        <button type="button" className="btn btn-accent min-h-12 flex-1" onClick={submit} disabled={!chosen}>
          Save and scan the next card
        </button>
        <button type="button" className="btn min-h-12" onClick={onSkip}>
          Skip
        </button>
      </div>
    </section>
  );
}

export function Summary({ rows, onClear, onUndo }: { rows: LabResult[]; onClear: () => void; onUndo: () => void }) {
  const [copied, setCopied] = useState(false);
  const s = summarize(rows);
  const lines: [string, string][] = [
    ["Scans saved", String(s.scans)],
    ["Name read right", `${s.nameRight} (${pct(s.nameRight, s.scans)})`],
    ["Corner readable", `${s.lineReadable} (${pct(s.lineReadable, s.scans)})`],
    ["Right printing from the corner", `${s.linePrintingRight} (${pct(s.linePrintingRight, s.scans)})`],
    ["Language right (corner)", `${s.langRight} of ${s.lineReadable}`],
    ["Foil mark matches foil", `${s.foilMarkRight} of ${s.foilMarkRead} read`],
    ["Picture match: whole card best", `${s.cardTop1} (${pct(s.cardTop1, s.scans)})`],
    ["Picture match: art only best", `${s.artTop1} (${pct(s.artTop1, s.scans)})`],
    ["Right printing once the card is known", `${s.printingRightAny} (${pct(s.printingRightAny, s.scans)})`],
    ["On its own: right card", `${s.cardFound} (${pct(s.cardFound, s.scans)})`],
    ["On its own: right printing", `${s.printingFound} (${pct(s.printingFound, s.scans)})`],
    ["Named a wrong card", String(s.wrongCard)],
    ["Average time reading", `${(s.avgMs / 1000).toFixed(1)} s`],
    ...(s.avgTotalMs !== null ? ([["Average time from the tap", `${(s.avgTotalMs / 1000).toFixed(1)} s`]] as [string, string][]) : []),
  ];
  const copy = async () => {
    await navigator.clipboard.writeText(resultsText(rows));
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  };
  return (
    <section className="panel p-4">
      <h2 className="display text-xl">3. Results so far</h2>
      <table className="mt-3 w-full text-sm">
        <tbody>
          {lines.map(([k, v]) => (
            <tr key={k} className="border-t border-foreground/10">
              <td className="py-1.5 pr-3 opacity-80">{k}</td>
              <td className="py-1.5 text-right font-semibold">{v}</td>
            </tr>
          ))}
        </tbody>
      </table>
      <div className="mt-4 flex flex-wrap gap-3">
        <button type="button" className="btn btn-accent min-h-11" onClick={copy} disabled={!rows.length}>
          {copied ? "Copied" : "Copy results"}
        </button>
        <button type="button" className="btn min-h-11" onClick={() => void savePictureSheet(rows)} disabled={!rows.length}>
          Save pictures
        </button>
        <button type="button" className="btn min-h-11" onClick={onUndo} disabled={!rows.length}>
          Remove last scan
        </button>
        <button
          type="button"
          className="btn min-h-11"
          disabled={!rows.length}
          onClick={() => window.confirm(`Delete all ${rows.length} saved scans from this phone?`) && onClear()}
        >
          Clear all
        </button>
      </div>
      <p className="mt-2 text-xs opacity-70">
        Copy results and paste them into the chat with Claude when you&apos;re done. Save pictures downloads one image of every
        scan that went wrong (the straightened card, and what the reader saw for the name and the corner): attach it too.
      </p>
      <ScanGallery rows={rows} />
    </section>
  );
}

export const nameWrong = (r: LabResult) => (r.nameMatch ?? "").toLowerCase() !== r.trueName.toLowerCase();

export const cornerWrong = (r: LabResult) => r.linePrinting !== r.truePrinting;

// What each scan saw, so a failed read can be screenshotted and looked at (glare, blur or a wrong crop).
export function ScanGallery({ rows }: { rows: LabResult[] }) {
  const [open, setOpen] = useState(false);
  const [all, setAll] = useState(false);
  if (!rows.length) return null;
  const failed = rows.filter((r) => nameWrong(r) || cornerWrong(r));
  const shown = (all ? rows : failed).slice().reverse();
  const images = open ? readImages() : {};
  return (
    <div className="mt-5">
      <button type="button" className="btn min-h-11 w-full" onClick={() => setOpen(!open)}>
        {open ? "Hide" : "Show"} failed reads ({failed.length})
      </button>
      {open ? (
        <>
          <label className="mt-3 flex min-h-11 items-center gap-2 text-sm">
            <input type="checkbox" className="h-5 w-5" checked={all} onChange={(e) => setAll(e.target.checked)} /> Show every scan, not only failed ones
          </label>
          <ul className="mt-2 space-y-4">
            {shown.map((r) => {
              const img = images[r.at];
              return (
                <li key={r.at} className="border-t border-foreground/10 pt-3 text-sm">
                  <div className="font-semibold">
                    {r.trueName} · {r.trueSet.toUpperCase()} #{r.trueNumber}
                    {r.foil ? " · foil" : ""}
                    {r.sleeved ? " · sleeved" : ""} · {r.source}
                  </div>
                  <div className="mt-2 flex gap-3">
                    {img ? <img src={img.card} alt="" className="w-24 shrink-0 self-start rounded" /> : null}
                    <div className="min-w-0 flex-1 space-y-2">
                      {img ? <img src={img.name} alt="" className="max-h-8 max-w-full rounded bg-white" /> : null}
                      <div className={nameWrong(r) ? "text-red-400" : ""}>
                        Name: “{r.nameRead || "nothing"}” → {r.nameMatch ?? "no match"}
                        {r.nameVia === "closest" ? " (closest name)" : ""}
                      </div>
                      {img ? <img src={img.line} alt="" className="max-h-12 max-w-full rounded bg-white" /> : null}
                      <div className={cornerWrong(r) ? "text-red-400" : ""}>
                        Corner: “{r.lineRead.slice(0, 80) || "nothing"}” → {r.linePrinting ?? "no printing"}
                      </div>
                      {!img ? <div className="text-xs opacity-60">No pictures kept for this scan.</div> : null}
                    </div>
                  </div>
                </li>
              );
            })}
          </ul>
        </>
      ) : null}
    </div>
  );
}

// One image of every failed scan (or every scan when none failed): the straightened card, the name and corner crops
// as the reader saw them, and what came out. Downloaded, so David can attach it to the chat (round 6: five rounds
// were tuned without seeing a single crop).
export async function savePictureSheet(rows: LabResult[]) {
  const images = readImages();
  const failed = rows.filter((r) => nameWrong(r) || cornerWrong(r));
  const list = (failed.length ? failed : rows).filter((r) => images[r.at]).slice(-16);
  if (!list.length) {
    window.alert("No pictures are kept for these scans (only scans saved on this phone have them).");
    return;
  }
  const W = 1100;
  const H = 330;
  const c = document.createElement("canvas");
  c.width = W;
  c.height = H * list.length;
  const ctx = c.getContext("2d");
  if (!ctx) return;
  ctx.fillStyle = "#fff";
  ctx.fillRect(0, 0, c.width, c.height);
  const fit = async (src: string, x: number, y: number, maxW: number, maxH: number) => {
    try {
      const img = await loadImage(src);
      const k = Math.min(maxW / img.naturalWidth, maxH / img.naturalHeight);
      ctx.drawImage(img, x, y, img.naturalWidth * k, img.naturalHeight * k);
      return img.naturalHeight * k;
    } catch {
      return 0;
    }
  };
  for (let i = 0; i < list.length; i++) {
    const r = list[i];
    const img = images[r.at];
    const y = i * H;
    ctx.fillStyle = "#ddd";
    ctx.fillRect(0, y, W, 2);
    await fit(img.card, 10, y + 10, 220, H - 20);
    ctx.fillStyle = "#000";
    ctx.font = "bold 18px sans-serif";
    ctx.fillText(`${r.trueName} · ${r.trueSet.toUpperCase()} #${r.trueNumber}${r.foil ? " · foil" : ""} · ${r.foundBy ?? "?"}`.slice(0, 90), 245, y + 28);
    ctx.font = "15px sans-serif";
    const nameH = await fit(img.name, 245, y + 40, 840, 70);
    ctx.fillStyle = nameWrong(r) ? "#b00" : "#060";
    ctx.fillText(`Name: "${r.nameRead}" -> ${r.nameMatch ?? "no match"}`.slice(0, 110), 245, y + 58 + nameH);
    const lineH = await fit(img.line, 245, y + 72 + nameH, 840, 150);
    ctx.fillStyle = cornerWrong(r) ? "#b00" : "#060";
    ctx.fillText(`Corner: "${r.lineRead}" -> ${r.linePrinting ?? "no printing"}`.slice(0, 110), 245, y + 92 + nameH + lineH);
  }
  const a = document.createElement("a");
  a.href = c.toDataURL("image/jpeg", 0.85);
  a.download = `scan-lab-${new Date().toISOString().slice(0, 16).replace(/[:T]/g, "-")}.jpg`;
  a.click();
}

export const LANGS: [string, string][] = [
  ["en", "English"], ["ja", "Japanese"], ["de", "German"], ["fr", "French"], ["es", "Spanish"], ["it", "Italian"],
  ["pt", "Portuguese"], ["ru", "Russian"], ["ko", "Korean"], ["zhs", "Chinese (simplified)"], ["zht", "Chinese (traditional)"],
];
