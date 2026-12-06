"use client";
// Playtester alpha (David, Dec 1, 2026): admins see how much of the deck the rules engine plays by itself, and a
// way into a game against bots. Counted by copies, commander included; basic lands count as covered.
import Link from "next/link";
import { Swords } from "@/components/icons/swords";
import { useEffect, useState } from "react";
import type { Coverage } from "@/core/engine-table/coverage";

export function AlphaPlay({ deckId, size, className = "" }: { deckId: string; size: number; className?: string }) {
  const [c, setC] = useState<Coverage | null>(null);
  useEffect(() => {
    // Asked again when the deck's size changes, so adds and cuts show up.
    const t = setTimeout(() => {
      fetch(`/api/engine/coverage?deck=${deckId}`)
        .then((r) => (r.ok ? r.json() : null))
        .then((x: Coverage | null) => setC(x && typeof x.pct === "number" ? x : null))
        .catch(() => {});
    }, 800);
    return () => clearTimeout(t);
  }, [deckId, size]);
  const title = c
    ? `${c.covered} of ${c.total} cards play automatically in the rules engine.${c.missing.length ? ` By hand: ${c.missing.map((m) => m.name).join(", ")}` : ""}`
    : "Play this deck against bots on the rules engine (alpha, only you see this)";
  return (
    <Link href={`/decks/${deckId}/table`} className={`btn ${className}`} title={title}>
      <Swords size={16} strokeWidth={2} aria-hidden />
      Bots
      <span className={`rounded px-1 text-xs ${c?.pct === 100 ? "bg-green-700/60 text-white" : "bg-foreground/15"}`}>{c ? `${c.pct}% auto` : "alpha"}</span>
    </Link>
  );
}
