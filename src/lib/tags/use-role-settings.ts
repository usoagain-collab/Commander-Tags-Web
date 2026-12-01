"use client";

// A deck's role targets and custom roles: edited with the sliders, saved to the deck half a second after
// the last change. Not part of Ctrl+Z, which stays for card edits (Phase 3 plan).
import { useEffect, useRef, useState } from "react";
import { browserApi } from "@/api/browser";
import type { CustomRole } from "@/core/tags/role-settings";

export function useRoleSettings(deckId: string, initialTargets: Record<string, number>, initialCustom: CustomRole[], readOnly: boolean) {
  const api = browserApi();
  const [targets, setTargets] = useState(initialTargets);
  const [custom, setCustom] = useState(initialCustom);
  const [saveError, setSaveError] = useState<string | null>(null);
  const first = useRef(true);

  useEffect(() => {
    if (first.current) {
      first.current = false;
      return;
    }
    if (readOnly) return;
    const timer = setTimeout(async () => {
      const { error } = await api.decks.update(deckId, { role_targets: targets, custom_roles: custom });
      setSaveError(error ? `Couldn't save role targets: ${error.message}` : null);
    }, 500);
    return () => clearTimeout(timer);
  }, [targets, custom, deckId, readOnly, api]);

  return { targets, setTargets, custom, setCustom, saveError };
}
