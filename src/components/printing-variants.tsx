// What sets a printing apart (Prerelease, Surge foil, Borderless…), one small line under a printing's set and number.
// Used by every printing list: the deck's printing picker, the collection sheet and the scanner's tray.
import { variantLabels } from "@/core/deck/printing";

export function VariantLine({ p }: { p: { variants?: string[] | null; set?: string; number?: string } }) {
  const labels = variantLabels(p);
  if (!labels.length) return null;
  return <span className="block truncate text-xs font-semibold opacity-90">{labels.join(" · ")}</span>;
}
