// One trade (migration 0073): both sides with prices, where it stands, the buttons for your next step, and the
// trade log with messages. Opening it marks its notices read.
import { notFound } from "next/navigation";
import { serverApi } from "@/api/server";
import { readTrade } from "@/core/trade/trade";
import { cardInfo } from "@/lib/trade/load";
import { TradeView } from "./trade-view";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export const metadata = { title: "Trade · Deck Genome", robots: { index: false } };

export default async function TradePage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  if (!UUID.test(id)) notFound();
  const api = await serverApi();
  const { data, error } = await api.trades.view(id);
  if (error) {
    return (
      <main className="mx-auto max-w-3xl px-4 py-8 text-sm opacity-80">
        <p>Trading isn&apos;t switched on yet.</p>
      </main>
    );
  }
  const trade = readTrade(data);
  if (!trade) notFound();
  const info = await cardInfo(api, [...new Set(trade.items.map((i) => i.oracle_id))]);
  return <TradeView trade={trade} info={info} />;
}
