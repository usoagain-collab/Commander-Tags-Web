// Scanner v0.1: the lab's own record of each scan (kept on the phone, like the older methods' results), and the
// capture file saved with labeled test frames. Pure code, tested in model.test.ts.

export const MODEL_RESULTS_KEY = "scan-lab:model-results";

export interface ModelResult {
  at: string; // ISO time
  guess: string; // printing id the scanner picked
  truth: string; // printing id David tapped
  rightCard: boolean;
  rightPrinting: boolean;
  sure: boolean; // the scanner decided on its own
  gap: number;
  frames: number;
  ms: number; // card in view -> decision
  runMs: number; // typical time per frame (corners + recognizer)
  backend: string;
  saved: boolean; // uploaded as a test capture
  pictureGuess?: string; // printing the fingerprint alone picked (before the printing check, Nov 29, 2026)
  printingMs?: number; // how long the printing check took, when it ran
}

export function readModelResults(raw: string | null): ModelResult[] {
  try {
    const rows = JSON.parse(raw ?? "[]");
    return Array.isArray(rows) ? rows.filter((r) => r && typeof r.guess === "string" && typeof r.truth === "string") : [];
  } catch {
    return [];
  }
}

export interface ModelSummary {
  scans: number;
  rightCard: number;
  rightPrinting: number;
  rightPrintingPicture: number; // from the fingerprint alone
  printingChecks: number;
  medianPrintingMs: number;
  sure: number;
  sureWrong: number; // sure, but the wrong card: the number that must stay near 0
  medianMs: number;
  medianRunMs: number;
  saved: number;
}

const median = (xs: number[]) => {
  if (!xs.length) return 0;
  const s = [...xs].sort((a, b) => a - b);
  return s[Math.floor(s.length / 2)];
};

export function summarizeModel(rows: ModelResult[]): ModelSummary {
  return {
    scans: rows.length,
    rightCard: rows.filter((r) => r.rightCard).length,
    rightPrinting: rows.filter((r) => r.rightPrinting).length,
    rightPrintingPicture: rows.filter((r) => (r.pictureGuess ?? r.guess) === r.truth).length,
    printingChecks: rows.filter((r) => r.printingMs !== undefined).length,
    medianPrintingMs: Math.round(median(rows.flatMap((r) => (r.printingMs === undefined ? [] : [r.printingMs])))),
    sure: rows.filter((r) => r.sure).length,
    sureWrong: rows.filter((r) => r.sure && !r.rightCard).length,
    medianMs: Math.round(median(rows.map((r) => r.ms))),
    medianRunMs: Math.round(median(rows.map((r) => r.runMs))),
    saved: rows.filter((r) => r.saved).length,
  };
}

const pct = (n: number, of: number) => (of ? `${Math.round((n / of) * 100)}%` : "-");

export function modelResultsText(rows: ModelResult[]): string {
  const s = summarizeModel(rows);
  return [
    `Scanner v0.1, ${s.scans} scans (${s.saved} saved as test captures)`,
    `Right card ${pct(s.rightCard, s.scans)} (${s.rightCard}), right printing ${pct(s.rightPrinting, s.scans)} (${s.rightPrinting})`,
    `Right printing from the picture alone ${pct(s.rightPrintingPicture, s.scans)} (${s.rightPrintingPicture}); printing check ran ${s.printingChecks} times, typical ${(s.medianPrintingMs / 1000).toFixed(1)} s`,
    `Sure on its own ${pct(s.sure, s.scans)} (${s.sure}), sure but wrong card ${s.sureWrong}`,
    `Typical time to a decision ${(s.medianMs / 1000).toFixed(1)} s, per frame ${s.medianRunMs} ms`,
    ...rows.map((r) => `${r.at.slice(0, 19)}  ${r.rightCard ? (r.rightPrinting ? "right" : "card ok, printing wrong") : "WRONG"}  ${r.sure ? "sure" : "unsure"} gap ${r.gap.toFixed(3)}  ${r.frames} frames  ${r.backend}`),
  ].join("\n");
}

// What a test capture's meta.json holds (read by scripts/pull-scan-captures.mjs on the laptop).
export interface CaptureMeta {
  format: "dg-scan-capture/1";
  scanner: string;
  captured_at: string;
  device: string;
  frames: { file: string; width: number; height: number; corners: [number, number][] | null; present: number }[];
  printing: { id: string; face: number; oracle_id: string; name: string; set: string; collector_number: string };
  guess: { id: string; sure: boolean; gap: number; right_card: boolean; right_printing: boolean };
  foil: boolean;
  sleeved: boolean;
  note: string;
}
