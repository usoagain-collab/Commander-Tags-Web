"use server";

// Trading (migration 0073): every step runs as the signed-in person through the trade functions in the database,
// which check everything again (who may see what, copies on hand, whose turn it is). After a step that needs the
// other person, they get an email unless they switched trade emails off.
import { revalidatePath } from "next/cache";
import { serverApi, getCurrentUser } from "@/api/server";
import type { Json } from "@/api/db";
import { TRADE_AREA_MAX, TRADE_MESSAGE_MAX, TRADE_NOTE_MAX, tradeError, type TradeAction } from "@/core/trade/trade";
import { notifyTrade } from "@/lib/trade/notify";

export type TradeResult = { ok: true; id?: string; status?: string } | { ok: false; error: string };

const OFF = "Trading isn't switched on yet. Try again soon.";
const clip = (v: unknown, max: number) => {
  const s = String(v ?? "").trim().slice(0, max);
  return s || null;
};
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

async function signedIn() {
  const [api, user] = await Promise.all([serverApi(), getCurrentUser()]);
  return user ? { api, user } : null;
}

export async function saveTradeProfile(p: { on: boolean; listed: boolean; area: string; note: string; showWants: boolean; emails: boolean }): Promise<TradeResult> {
  const s = await signedIn();
  if (!s) return { ok: false, error: "Sign in first." };
  const { error } = await s.api.trades.setProfile({
    on: p.on === true,
    listed: p.listed !== false,
    area: clip(p.area, TRADE_AREA_MAX),
    note: clip(p.note, TRADE_NOTE_MAX),
    showWants: p.showWants !== false,
  });
  if (error) return { ok: false, error: tradeError(error.message, OFF) };
  const { error: e2 } = await s.api.trades.setEmails(s.user.id, p.emails !== false);
  if (e2) return { ok: false, error: tradeError(e2.message, OFF) };
  revalidatePath("/trades");
  return { ok: true };
}

type Item = { from: "me" | "them"; oracle_id: string; printing_id: string | null; finish: string; quantity: number };
const cleanItems = (items: Item[]): Json =>
  (Array.isArray(items) ? items : []).slice(0, 100).map((i) => ({
    from: i.from === "me" ? "me" : "them",
    oracle_id: String(i.oracle_id),
    printing_id: i.printing_id ? String(i.printing_id) : null,
    finish: i.finish === "foil" || i.finish === "etched" ? i.finish : "nonfoil",
    quantity: Math.max(1, Math.min(99, Math.floor(Number(i.quantity) || 1))),
  }));

/** A new offer to `to`, or a counter on `counterOf` when given. */
export async function sendOffer(to: string, items: Item[], message: string, counterOf?: string | null): Promise<TradeResult> {
  const s = await signedIn();
  if (!s) return { ok: false, error: "Sign in first." };
  if (!UUID.test(to) || (counterOf && !UUID.test(counterOf))) return { ok: false, error: "Trade not found." };
  const msg = clip(message, TRADE_MESSAGE_MAX);
  let id: string;
  if (counterOf) {
    const { error } = await s.api.trades.counter(counterOf, cleanItems(items), msg);
    if (error) return { ok: false, error: tradeError(error.message, OFF) };
    id = counterOf;
  } else {
    const { data, error } = await s.api.trades.propose(to, cleanItems(items), msg);
    if (error || !data) return { ok: false, error: tradeError(error?.message, OFF) };
    id = data as string;
  }
  await notifyTrade(s.api, id, counterOf ? "counter" : "offer", s.user.id);
  revalidatePath("/trades");
  return { ok: true, id };
}

export async function answerTrade(id: string, action: TradeAction, message: string): Promise<TradeResult> {
  const s = await signedIn();
  if (!s) return { ok: false, error: "Sign in first." };
  if (!UUID.test(id)) return { ok: false, error: "Trade not found." };
  const { data, error } = await s.api.trades.answer(id, action, clip(message, TRADE_MESSAGE_MAX));
  if (error) return { ok: false, error: tradeError(error.message, OFF) };
  const status = String(data ?? "");
  const kind = action === "received" ? (status === "completed" ? "completed" : "received") : action;
  await notifyTrade(s.api, id, kind, s.user.id);
  revalidatePath("/trades");
  return { ok: true, status };
}

export async function blockTrader(userId: string, on: boolean): Promise<TradeResult> {
  const s = await signedIn();
  if (!s) return { ok: false, error: "Sign in first." };
  if (!UUID.test(userId)) return { ok: false, error: "Not found." };
  const { error } = await s.api.trades.block(userId, on);
  if (error) return { ok: false, error: tradeError(error.message, OFF) };
  revalidatePath("/trades");
  return { ok: true };
}

export async function reportTrader(userId: string | null, tradeId: string | null, reason: string): Promise<TradeResult> {
  const s = await signedIn();
  if (!s) return { ok: false, error: "Sign in first." };
  if ((userId && !UUID.test(userId)) || (tradeId && !UUID.test(tradeId))) return { ok: false, error: "Not found." };
  const { error } = await s.api.trades.report(userId, tradeId, String(reason ?? "").slice(0, 1000));
  if (error) return { ok: false, error: tradeError(error.message, OFF) };
  return { ok: true };
}
