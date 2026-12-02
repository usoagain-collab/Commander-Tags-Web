
// Scan lab: crop pictures per scan, kept in local storage (split from src/app/admin/scan-lab/scan-lab.tsx, refactor M5a).
import { loadImage, type ScanOutput } from "@/lib/scan/pipeline";

export /* ---------- crop pictures kept with each saved scan ---------- */

const IMAGES_KEY = "scan-lab:images";

export type ScanImages = { card: string; name: string; line: string };

export function readImages(): Record<string, ScanImages> {
  try {
    const v = JSON.parse(localStorage.getItem(IMAGES_KEY) ?? "{}");
    return v && typeof v === "object" ? v : {};
  } catch {
    return {};
  }
}

export function writeImages(all: Record<string, ScanImages>) {
  // Local storage holds about 5 MB; when full, drop the oldest scans' pictures (their results stay).
  const keys = Object.keys(all).sort();
  for (;;) {
    try {
      localStorage.setItem(IMAGES_KEY, JSON.stringify(all));
      return;
    } catch {
      const oldest = keys.shift();
      if (!oldest) return;
      delete all[oldest];
    }
  }
}

export function dropImages(ats: string[]) {
  const all = readImages();
  for (const at of ats) delete all[at];
  writeImages(all);
}

export async function shrink(src: string, width: number): Promise<string> {
  const img = await loadImage(src);
  const c = document.createElement("canvas");
  c.width = Math.min(width, img.naturalWidth);
  c.height = Math.round((img.naturalHeight * c.width) / img.naturalWidth);
  c.getContext("2d")?.drawImage(img, 0, 0, c.width, c.height);
  return c.toDataURL("image/jpeg", 0.7);
}

export async function saveImages(at: string, out: ScanOutput) {
  try {
    const [card, name, line] = await Promise.all([shrink(out.cardImage, 200), shrink(out.nameImage, 450), shrink(out.lineImage, 550)]);
    writeImages({ ...readImages(), [at]: { card, name, line } });
  } catch {
    // pictures are a nice-to-have; the result itself is already saved
  }
}
