"use client";

// Block or report a trader (migration 0073). Blocking hides each of you from the other and cancels open trades.
import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { blockTrader, reportTrader } from "@/app/trades/actions";

export function TraderActions({ userId, name, blocked, tradeId = null }: { userId: string; name: string; blocked: boolean; tradeId?: string | null }) {
  const router = useRouter();
  const [open, setOpen] = useState<null | "report">(null);
  const [reason, setReason] = useState("");
  const [note, setNote] = useState<string | null>(null);
  const [pending, start] = useTransition();

  const toggleBlock = () =>
    start(async () => {
      if (!blocked && !window.confirm(`Block ${name}? You won't see each other's trade pages and open trades between you are cancelled.`)) return;
      const r = await blockTrader(userId, !blocked);
      setNote(r.ok ? (blocked ? `${name} is unblocked.` : `${name} is blocked.`) : r.error);
      router.refresh();
    });

  const sendReport = () =>
    start(async () => {
      const r = await reportTrader(userId, tradeId, reason);
      setNote(r.ok ? "Thanks. We'll look into it." : r.error);
      if (r.ok) {
        setOpen(null);
        setReason("");
      }
    });

  return (
    <div className="flex flex-col items-end gap-2 text-sm">
      <div className="flex gap-2">
        <button type="button" className="btn min-h-10 px-3" onClick={() => setOpen(open ? null : "report")} disabled={pending}>
          Report
        </button>
        <button type="button" className="btn min-h-10 px-3" onClick={toggleBlock} disabled={pending}>
          {blocked ? "Unblock" : "Block"}
        </button>
      </div>
      {open === "report" && (
        <div className="panel w-full max-w-sm space-y-2 p-3">
          <label className="flex flex-col">
            <span className="opacity-80">What happened?</span>
            <textarea value={reason} onChange={(e) => setReason(e.target.value)} maxLength={1000} rows={3} className="mt-1 rounded-md border border-foreground/20 bg-background p-2" />
          </label>
          <button type="button" className="btn btn-accent min-h-10 px-3" disabled={pending || !reason.trim()} onClick={sendReport}>
            Send report
          </button>
        </div>
      )}
      {note && <p role="status" className="opacity-80">{note}</p>}
    </div>
  );
}
