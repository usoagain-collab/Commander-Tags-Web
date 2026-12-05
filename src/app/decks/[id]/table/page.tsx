// Playtester alpha (David, Dec 1, 2026): a real game against bots on the rules engine (src/lib/engine).
// Admins only for now (ADMIN_USER_IDS); everyone else gets the ordinary 404. Pick opponents first, then play.
import Link from "next/link";
import { notFound } from "next/navigation";
import { isAdmin } from "@/lib/admin/access";
import { coverageOf, loadGameDecks } from "@/lib/engine-table/load";
import { serverApi, getCurrentUser } from "@/api/server";
import { loadDeck, UUID } from "../load-deck";
import { EngineTable } from "./engine-table";
import { ArrowLeft } from "@/components/icons/arrow-left";
import { Play } from "@/components/icons/play";

export const metadata = { title: "Play vs bots (alpha) · Deck Genome", robots: { index: false } };

export default async function TablePage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const { id } = await params;
  const sp = await searchParams;
  const user = await getCurrentUser();
  if (!UUID.test(id) || !isAdmin(user?.id)) notFound();
  const { deck } = await loadDeck(id, "playtest");
  if (!deck) notFound();
  const api = await serverApi();
  const { data: mine } = await api.decks.mineByName(user!.id);
  const decks = (mine ?? []) as { id: string; name: string }[];
  if (!decks.some((d) => d.id === id)) decks.unshift({ id, name: deck.name });

  const raw = sp.b;
  const bots = (Array.isArray(raw) ? raw : raw ? [raw] : []).filter((b) => UUID.test(b) && decks.some((d) => d.id === b)).slice(0, 3);

  if (bots.length) {
    const nameOf = (x: string) => decks.find((d) => d.id === x)!.name;
    const game = await loadGameDecks(api, [{ id, name: deck.name }, ...bots.map((b) => ({ id: b, name: nameOf(b) }))]);
    return (
      <div data-theme="dark" className="h-full bg-background text-foreground">
        <EngineTable decks={game} />
      </div>
    );
  }

  const coverage = await coverageOf(api, decks.map((d) => d.id));
  const mineCov = coverage.get(id)!;
  const ready = decks.filter((d) => coverage.get(d.id)?.pct === 100);
  const defaults = [ready.find((d) => d.id !== id) ?? ready[0] ?? decks[0]];
  return (
    <div data-theme="dark" className="min-h-full bg-background text-foreground">
      <main className="mx-auto max-w-2xl px-4 py-8">
        <Link href={`/decks/${id}`} className="text-sm opacity-70 hover:underline">
          <ArrowLeft size={14} aria-hidden className="mr-1 inline-block align-[-2px]" />
          {deck.name}
        </Link>
        <h1 className="display mt-2 text-3xl">Play vs bots</h1>
        <p className="mt-1 text-sm opacity-70">Alpha: only you can see this. The rules engine plays every card it has a script for; the rest you resolve by hand.</p>

        <section className="panel mt-6 p-4">
          <h2 className="font-semibold">
            {deck.name}: {mineCov.pct}% plays automatically
          </h2>
          <p className="text-sm opacity-70">
            {mineCov.covered} of {mineCov.total} cards (basic lands count as covered).
          </p>
          {mineCov.missing.length > 0 && (
            <p className="mt-2 text-sm">
              By hand: {mineCov.missing.map((m) => `${m.name}${m.quantity > 1 ? ` ×${m.quantity}` : ""}`).join(", ")}
            </p>
          )}
        </section>

        <form method="get" className="panel mt-4 space-y-3 p-4">
          <h2 className="font-semibold">Opponents</h2>
          <p className="text-sm opacity-70">Each bot plays one of your decks. Pick 1 to 3; decks at 100% play best.</p>
          {[0, 1, 2].map((i) => (
            <label key={i} className="flex items-center gap-3 text-sm">
              <span className="w-12">Bot {i + 1}</span>
              <select name="b" defaultValue={defaults[i]?.id ?? ""} className="flex-1 rounded-md border border-line bg-panel-raised px-2 py-2">
                <option value="">{i === 0 ? "Pick a deck" : "No bot"}</option>
                {decks.map((d) => (
                  <option key={d.id} value={d.id}>
                    {d.name} · {coverage.get(d.id)?.pct ?? 0}%
                  </option>
                ))}
              </select>
            </label>
          ))}
          <button type="submit" className="btn btn-accent w-full justify-center py-3">
            <Play size={16} aria-hidden />
            Start game
          </button>
        </form>
      </main>
    </div>
  );
}
