"use client";

import { useEffect, useState } from "react";
import { setCheckinOptIn } from "@/lib/checkin/optin";

/** Off unless ticked. Applies to Discord, Google and email sign-ups alike (see src/lib/checkin/optin.ts). */
export function CheckinOptIn() {
  const [on, setOn] = useState(false);
  useEffect(() => setCheckinOptIn(on), [on]);
  return (
    <label className="mb-5 flex min-h-11 cursor-pointer items-start gap-3 text-sm">
      <input type="checkbox" checked={on} onChange={(e) => setOn(e.target.checked)} className="mt-0.5 size-5 shrink-0 accent-[var(--color-accent,currentColor)]" />
      <span className="opacity-85">
        Email me three quick questions once a month about how my decks are going. Optional; turn it off any time in Settings.
      </span>
    </label>
  );
}
