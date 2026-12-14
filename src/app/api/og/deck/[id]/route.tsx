// Link preview picture for a deck (1200 x 630), shown when a deck link is pasted into Discord, Reddit and the like.
// Read with no cookies (loadPublicDeck), so only unlisted and public decks ever get a picture; anything else gets the
// plain site card. The art is the commander's art crop from Scryfall's image CDN, credited on the picture as
// Scryfall's image rules ask (src/core/art-credit.ts).
import { ImageResponse } from "next/og";
import { loadPublicDeck, UUID } from "@/app/decks/[id]/load-deck";
import { printingImage } from "@/core/deck/printing";
import { artCreditText } from "@/core/art-credit";

const SIZE = { width: 1200, height: 630 };
const BAR = ["#c9a26b", "#5fbf7f", "#5aa9e6", "#ef6a4f", "#b08be0"];
const CACHE = "public, max-age=3600, s-maxage=3600, stale-while-revalidate=86400";

export async function GET(_req: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const loaded = UUID.test(id) ? await loadPublicDeck(id.toLowerCase(), "playtest").catch(() => null) : null;
  const deck = loaded?.deck ? loaded : null;

  let name = "Deck Genome";
  let line = "Build Commander decks by what cards do";
  let art: string | null = null;
  let credit: string | null = null;
  let bracket: number | null = null;
  if (deck && deck.deck) {
    const rows = deck.rows.filter((r) => r.board === "commander");
    const ids = new Set(rows.map((r) => r.oracle_id));
    const commanders = deck.cards.filter((c) => ids.has(c.oracle_id));
    const printing = rows.map((r) => r.printing ?? deck.preferred[r.oracle_id]).find(Boolean);
    const size = deck.rows.filter((r) => r.board === "commander" || r.board === "main").reduce((n, r) => n + r.quantity, 0);
    name = deck.deck.name;
    line = [commanders.map((c) => c.name).join(" & ") || "Commander deck", `${size} cards`, deck.builder?.name && `by ${deck.builder.name}`]
      .filter(Boolean)
      .join("  ·  ");
    bracket = deck.deck.target_bracket ?? 3;
    if (printing) {
      art = printingImage(printing.id, "art_crop");
      credit = artCreditText([printing.artist]);
    } else {
      const lead = commanders.find((c) => c.image_art_crop);
      art = lead?.image_art_crop ?? null;
      credit = artCreditText([lead?.artist]);
    }
    // No credit known means no art: the rules don't allow an art crop without its artist.
    if (!credit) art = null;
  }

  return new ImageResponse(
    (
      <div style={{ width: "100%", height: "100%", display: "flex", position: "relative", background: "#161a2b", color: "#fff", fontFamily: "sans-serif" }}>
        {art && (
          <img src={art} alt="" width={1200} height={630} style={{ position: "absolute", inset: 0, width: 1200, height: 630, objectFit: "cover" }} />
        )}
        <div style={{ position: "absolute", inset: 0, display: "flex", background: "linear-gradient(180deg, rgba(22,26,43,0.15) 0%, rgba(22,26,43,0.55) 45%, rgba(22,26,43,0.96) 100%)" }} />
        <div style={{ position: "absolute", left: 64, right: 64, bottom: 56, display: "flex", flexDirection: "column", gap: 18 }}>
          <div style={{ display: "flex", alignItems: "center", gap: 14 }}>
            <div style={{ display: "flex", gap: 5 }}>
              {BAR.map((c) => (
                <div key={c} style={{ width: 9, height: 40, borderRadius: 4, background: c }} />
              ))}
            </div>
            <div style={{ fontSize: 30, fontWeight: 700, opacity: 0.9 }}>Deck Genome</div>
            {bracket && (
              <div style={{ display: "flex", marginLeft: 12, padding: "6px 18px", borderRadius: 999, background: "rgba(255,255,255,0.16)", fontSize: 26 }}>
                Bracket {bracket}
              </div>
            )}
          </div>
          <div style={{ fontSize: name.length > 34 ? 60 : 76, fontWeight: 800, lineHeight: 1.05, display: "flex" }}>{name.slice(0, 70)}</div>
          <div style={{ fontSize: 32, opacity: 0.88, display: "flex" }}>{line.slice(0, 110)}</div>
        </div>
        {credit && <div style={{ position: "absolute", right: 24, top: 18, fontSize: 18, opacity: 0.8, display: "flex" }}>{credit}</div>}
      </div>
    ),
    { ...SIZE, headers: { "Cache-Control": CACHE } },
  );
}
