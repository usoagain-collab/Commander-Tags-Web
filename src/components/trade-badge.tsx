"use client";

// Trades with something new for you (migration 0073), next to the header picture. The header is cached for
// everyone, so this asks after the page loads, only when signed in, and again when the tab comes back into view.
import { useEffect, useState } from "react";
import Link from "next/link";
import { browserApi } from "@/api/browser";
import { signedInHint } from "@/lib/look/look-client";

export function TradeBadge({ className = "" }: { className?: string }) {
  const [count, setCount] = useState(0);
  useEffect(() => {
    let alive = true;
    const check = async () => {
      if (!signedInHint() || document.visibilityState !== "visible") return;
      const { data, error } = await browserApi().trades.unread();
      if (alive && !error) setCount(Number(data) || 0);
    };
    void check();
    document.addEventListener("visibilitychange", check);
    return () => {
      alive = false;
      document.removeEventListener("visibilitychange", check);
    };
  }, []);
  if (!count) return null;
  return (
    <Link href="/trades" className={`flex min-h-10 items-center gap-1.5 rounded-full px-3 text-sm font-medium text-accent ${className}`} aria-label={`${count} trade${count === 1 ? "" : "s"} with news`}>
      <span className="inline-block h-2 w-2 rounded-full bg-accent" aria-hidden />
      Trades {count}
    </Link>
  );
}
