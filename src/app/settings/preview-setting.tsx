"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { browserApi } from "@/api/browser";
import type { PreviewMode } from "@/lib/tags/layout-prefs";

const OPTIONS: { value: PreviewMode; name: string; about: string }[] = [
  { value: "beside", name: "Next to the card", about: "Appears right beside the card your mouse is on. The cards use the full width." },
  { value: "float", name: "Far side", about: "Appears while your mouse is on a card, on the far side of the screen. The cards use the full width." },
  { value: "mouse", name: "Follow the mouse", about: "Appears next to your mouse and moves with it, off to the side so it never covers the pointer." },
  { value: "docked", name: "Docked", about: "A panel of its own with tags you can click, on the right unless you move it (Layout on the deck page)." },
  { value: "off", name: "Off", about: "No preview. The cards use the full width; click a card to see it and its tags." },
];

/** Card preview in the deck editor (wide screens; phones open the card instead). Saved in profiles.tag_view. */
export function PreviewSetting({ userId, initial }: { userId: string; initial: PreviewMode }) {
  const router = useRouter();
  const [mode, setMode] = useState(initial);
  const [message, setMessage] = useState<string | null>(null);

  async function choose(next: PreviewMode) {
    const before = mode;
    setMode(next);
    setMessage(null);
    // tag_view holds other choices too, so read the latest copy and change only this one.
    const { error } = await browserApi().profiles.setTagView(userId, { previewMode: next });
    if (error) {
      setMode(before);
      setMessage(`Couldn't save that: ${error.message}`);
      return;
    }
    setMessage("Saved.");
    // Decks opened earlier in this visit must not come back with the old choice.
    router.refresh();
  }

  return (
    <fieldset className="mt-6">
      <legend className="display text-xl">Card preview</legend>
      <p className="mt-1 text-sm opacity-80">How the deck editor shows the card under your mouse. Phones open the card instead.</p>
      <div className="mt-3 space-y-2">
        {OPTIONS.map((o) => (
          <label key={o.value} className={`panel flex min-h-14 cursor-pointer items-start gap-3 p-3 ${mode === o.value ? "border-accent" : ""}`}>
            <input type="radio" name="preview" checked={mode === o.value} onChange={() => choose(o.value)} className="mt-1 h-4 w-4 accent-accent" />
            <span>
              <span className="block font-medium">{o.name}</span>
              <span className="block text-sm opacity-80">{o.about}</span>
            </span>
          </label>
        ))}
      </div>
      <p aria-live="polite" className="mt-2 min-h-5 text-sm opacity-80">
        {message}
      </p>
    </fieldset>
  );
}
