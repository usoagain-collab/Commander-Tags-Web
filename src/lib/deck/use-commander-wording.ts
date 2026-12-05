"use client";

// The commanders' wording for the Search panel and overall Suggest (moved out of wording-ui.tsx, Dec 5, 2026). The
// wording code and the card details fetch load only after the page is up, so they stay out of the deck page's first
// load (200 KB budget).
import { useEffect, useRef, useState } from "react";
import type { CardSummary } from "@/core/deck/model";
import type { WordingPlan } from "@/core/search/wording-pairs";

export type CommanderWording = {
  /** Chips for the Search panel. */
  phrases: string[];
  /** What overall Suggest searches for: the commanders' wording plus what feeds it (null until loaded). */
  plan: WordingPlan | null;
};

/** The commanders' wording (details are cached per visit). */
export function useCommanderWording(commanders: CardSummary[]): CommanderWording {
  const key = commanders.map((c) => c.oracle_id).join(",");
  const [state, setState] = useState<{ key: string } & CommanderWording>({ key: "", phrases: [], plan: null });
  const live = useRef(key);

  useEffect(() => {
    live.current = key;
    if (!commanders.length) return;
    Promise.all([import("@/core/scryfall/card-details"), import("@/core/search/wording"), import("@/core/search/wording-pairs")])
      .then(async ([{ fetchCardDetails }, { wordingPhrases }, { wordingPlan }]) => {
        const texts = await Promise.all(
          commanders.map((c) =>
            fetchCardDetails(c.oracle_id).then((d) => ({ name: c.name, type_line: c.type_line, text: d.faces.map((f) => f.oracleText).join("\n") })),
          ),
        );
        if (live.current !== key) return;
        const lists = texts.map((t) => wordingPhrases(t.text, t.name, t.type_line, 8));
        // Each commander gets a turn, so partners both show.
        const out: string[] = [];
        for (let i = 0; out.length < 10 && lists.some((l) => l[i]); i++) for (const l of lists) if (l[i] && !out.includes(l[i])) out.push(l[i]);
        setState({ key, phrases: out, plan: wordingPlan(texts) });
      })
      .catch(() => live.current === key && setState({ key, phrases: [], plan: null }));
    // commanders is read through key.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key]);

  return state.key === key ? state : { phrases: [], plan: null };
}
