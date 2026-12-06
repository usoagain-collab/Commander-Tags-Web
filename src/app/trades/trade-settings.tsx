"use client";

// Trade settings (migration 0073): trading on or off, listed on Traders, area for meetups, a note, whether your
// wish list shows, trade emails, and the people you blocked.
import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { TRADE_AREA_MAX, TRADE_NOTE_MAX, traderName, type TradeProfile } from "@/core/trade/trade";
import { blockTrader, saveTradeProfile } from "./actions";

export function TradeSettings({ profile, blocked }: { profile: TradeProfile | null; blocked: { user_id: string; name: string | null }[] }) {
  const router = useRouter();
  const [on, setOn] = useState(!!profile);
  const [listed, setListed] = useState(profile?.listed ?? true);
  const [area, setArea] = useState(profile?.area ?? "");
  const [note, setNote] = useState(profile?.note ?? "");
  const [showWants, setShowWants] = useState(profile?.show_wants ?? true);
  const [emails, setEmails] = useState(profile?.emails ?? true);
  const [msg, setMsg] = useState<string | null>(null);
  const [pending, start] = useTransition();

  const save = () =>
    start(async () => {
      const r = await saveTradeProfile({ on, listed, area, note, showWants, emails });
      setMsg(r.ok ? "Saved." : r.error);
      router.refresh();
    });

  const box = "flex min-h-11 items-center gap-3";
  return (
    <section id="settings" className="panel mt-8 scroll-mt-20 space-y-3 p-4">
      <h2 className="text-lg font-semibold">Trade settings</h2>
      <label className={box}>
        <input type="checkbox" checked={on} onChange={(e) => setOn(e.target.checked)} className="h-5 w-5" />
        <span>Trading on (you get a trade page with your for-trade cards)</span>
      </label>
      {on && (
        <>
          <label className={box}>
            <input type="checkbox" checked={listed} onChange={(e) => setListed(e.target.checked)} className="h-5 w-5" />
            <span>Show me on the Traders list (off: only people with your link)</span>
          </label>
          <label className={box}>
            <input type="checkbox" checked={showWants} onChange={(e) => setShowWants(e.target.checked)} className="h-5 w-5" />
            <span>Show my wish list on my trade page</span>
          </label>
          <label className={box}>
            <input type="checkbox" checked={emails} onChange={(e) => setEmails(e.target.checked)} className="h-5 w-5" />
            <span>Email me about new offers and answers</span>
          </label>
          <label className="flex flex-col text-sm">
            <span className="opacity-80">Area, for meetups (optional)</span>
            <input value={area} onChange={(e) => setArea(e.target.value)} maxLength={TRADE_AREA_MAX} placeholder="e.g. Honolulu, or Mail only" className="mt-1 min-h-11 rounded-md border border-foreground/20 bg-background px-3" />
          </label>
          <label className="flex flex-col text-sm">
            <span className="opacity-80">Note on your trade page (optional)</span>
            <textarea value={note} onChange={(e) => setNote(e.target.value)} maxLength={TRADE_NOTE_MAX} rows={3} placeholder="What you're looking for, how you like to trade" className="mt-1 rounded-md border border-foreground/20 bg-background p-2" />
          </label>
        </>
      )}
      <div className="flex items-center gap-3">
        <button type="button" className="btn btn-accent min-h-11 px-4" disabled={pending} onClick={save}>
          {pending ? "Saving…" : "Save"}
        </button>
        {msg && <span role="status" className="text-sm opacity-80">{msg}</span>}
      </div>
      {blocked.length > 0 && (
        <div className="border-t border-line pt-3">
          <h3 className="font-semibold">Blocked</h3>
          <ul className="mt-2 space-y-1 text-sm">
            {blocked.map((b) => (
              <li key={b.user_id} className="flex items-center justify-between gap-2">
                <span>{traderName(b.name)}</span>
                <button
                  type="button"
                  className="btn min-h-10 px-3"
                  disabled={pending}
                  onClick={() => start(async () => { await blockTrader(b.user_id, false); router.refresh(); })}
                >
                  Unblock
                </button>
              </li>
            ))}
          </ul>
        </div>
      )}
    </section>
  );
}
