// Trading between players (migration 0073). No direct grants: every read and write goes through these functions,
// which check who may see and change what. Other people only ever see copies marked for trade.
import { sqlNull, type Db, type Json } from "./db";

export async function myProfile(db: Db) {
  return db.rpc("my_trade_profile");
}

export async function setProfile(db: Db, p: { on: boolean; listed: boolean; area: string | null; note: string | null; showWants: boolean }) {
  return db.rpc("set_trade_profile", {
    p_on: p.on,
    p_listed: p.listed,
    p_area: (p.area ?? sqlNull) as string,
    p_note: (p.note ?? sqlNull) as string,
    p_show_wants: p.showWants,
  });
}

/** Trade emails on or off (profiles.trade_emails, the person's own row). */
export async function setEmails(db: Db, userId: string, on: boolean) {
  return db.from("profiles").update({ trade_emails: on }).eq("id", userId);
}

export async function traders(db: Db) {
  return db.rpc("traders_list");
}

export async function trader(db: Db, userId: string) {
  return db.rpc("trader_view", { p_user: userId });
}

export async function propose(db: Db, to: string, items: Json, message: string | null) {
  return db.rpc("propose_trade", { p_to: to, p_items: items, p_message: (message ?? sqlNull) as string });
}

export async function counter(db: Db, id: string, items: Json, message: string | null) {
  return db.rpc("counter_trade", { p_id: id, p_items: items, p_message: (message ?? sqlNull) as string });
}

/** accept, decline, cancel, received or message. Answers the trade's status afterwards. */
export async function answer(db: Db, id: string, action: string, message: string | null) {
  return db.rpc("answer_trade", { p_id: id, p_action: action, p_message: (message ?? sqlNull) as string });
}

export async function mine(db: Db) {
  return db.rpc("my_trades");
}

/** One trade; opening it marks its notices read. */
export async function view(db: Db, id: string) {
  return db.rpc("trade_view", { p_id: id });
}

export async function unread(db: Db) {
  return db.rpc("trade_unread");
}

export async function block(db: Db, userId: string, on: boolean) {
  return db.rpc("block_trader", { p_user: userId, p_on: on });
}

export async function blocks(db: Db) {
  return db.rpc("my_trade_blocks");
}

export async function report(db: Db, userId: string | null, tradeId: string | null, reason: string) {
  return db.rpc("report_trader", { p_user: (userId ?? sqlNull) as string, p_trade: (tradeId ?? sqlNull) as string, p_reason: reason });
}

/** Service role only: where to email someone about a trade, and whether they want it. */
export async function emailTarget(db: Db, userId: string) {
  return db.from("profiles").select("trade_emails, display_name").eq("id", userId).maybeSingle();
}
