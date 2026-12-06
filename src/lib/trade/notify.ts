// Emails the other person after a trade step that needs them (migration 0073). Server only: reads their sign-in
// email with the service role. Best effort: a failed email never fails the trade step.
import "server-only";
import { adminApi } from "@/api/admin";
import type { Api } from "@/api";
import { emailReady, sendEmail } from "@/lib/email/send";
import { siteOrigin } from "@/lib/checkin/checkin";
import { buildTradeEmail } from "@/core/trade/email";
import { EMAIL_EVENTS, readTrade, traderName } from "@/core/trade/trade";

/** `api` is the signed-in person's own; `myId` is their user id. */
export async function notifyTrade(api: Api, tradeId: string, kind: string, myId: string) {
  if (!EMAIL_EVENTS.has(kind) || !emailReady() || !process.env.SUPABASE_SERVICE_ROLE_KEY) return;
  try {
    const { data } = await api.trades.view(tradeId);
    const trade = readTrade(data);
    if (!trade) return;
    const admin = adminApi();
    const [{ data: target }, { data: account }, { data: me }] = await Promise.all([
      admin.trades.emailTarget(trade.other.user_id),
      admin.accounts.byId(trade.other.user_id),
      admin.siteAdmin.displayName(myId),
    ]);
    const email = account?.user?.email;
    if (!email || !target || target.trade_emails === false) return;
    const origin = siteOrigin();
    const mail = buildTradeEmail({
      kind,
      from: traderName(me?.display_name?.trim() || null),
      toName: target.display_name ?? null,
      tradeUrl: `${origin}/trades/${tradeId}`,
      settingsUrl: `${origin}/trades#settings`,
    });
    await sendEmail({ to: email, ...mail });
  } catch {
    // Email is a nice-to-have; the trade itself already saved.
  }
}
