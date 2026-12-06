"use client";

// The deck's banner (refactor M5a): art, name, genome strip, Plays line, who built it, the bracket badge, the main
// buttons and the More menu.
import Link from "next/link";
import dynamic from "next/dynamic";
import { playsTags } from "@/core/tags/plays";
import { Avatar } from "@/components/avatar";
import { GenomeStrip } from "@/components/genome-strip";
import { Camera } from "@/components/icons/camera";
import { Copy } from "@/components/icons/copy";
import { DnaIcon } from "@/components/icons/dna";
import { Play } from "@/components/icons/play";
import { Plus } from "@/components/icons/plus";
import { Scissors } from "@/components/icons/scissors";
import { Search } from "@/components/icons/search";
import { Share2 } from "@/components/icons/share-2";
import { DeckHero, MoreMenu, type MoreGroup } from "../deck-hero";
import { PlaysLine } from "../plays-line";
import { BracketBadge } from "../bracket-badge";
import { renameDeckFromPage } from "../../actions";
import { useEditor, type Editor } from "./context";
import { HeaderButton } from "./bits";
import { useDeckPrice } from "./summary-panel";

const AlphaPlay = dynamic(() => import("../alpha-play").then((m) => m.AlphaPlay), { ssr: false });

/** The line under the deck name: guest note, precon, or who built a deck shared with you. */
function BuilderNote() {
  const { guest, ownerOnly, cobuilder, props } = useEditor();
  const builder = props.builder;
  if (guest)
    return (
      <p className="mt-1.5 text-sm [text-shadow:0_1px_8px_var(--art-shadow)]">
        Trying Deck Genome: this deck is kept in this browser. Sign in to save it to a free account.
      </p>
    );
  if (!ownerOnly) return null;
  if (builder?.precon)
    return (
      <p className="mt-1.5 flex flex-wrap items-center gap-x-2 text-sm [text-shadow:0_1px_8px_var(--art-shadow)]">
        <span className="rounded bg-accent/90 px-1.5 py-0.5 text-xs font-semibold text-black">Precon</span>
        <span className="font-semibold">{builder.precon.set_name}</span>
        {builder.precon.release && (
          <span className="opacity-80">
            {new Date(`${builder.precon.release}T12:00:00Z`).toLocaleDateString(undefined, { year: "numeric", month: "short", day: "numeric" })}
          </span>
        )}
        <Link href="/precons" className="underline opacity-80 hover:opacity-100">
          All precons
        </Link>
        <span className="text-xs opacity-60">
          List from{" "}
          <a href="https://mtgjson.com" target="_blank" rel="noreferrer" className="underline">
            MTGJSON
          </a>
        </span>
      </p>
    );
  if (builder?.name)
    return (
      <p className="mt-1.5 flex items-center gap-2 text-sm [text-shadow:0_1px_8px_var(--art-shadow)]">
        <Avatar url={builder.avatarUrl} name={builder.name} size={24} />
        <span>
          <span className="opacity-80">{cobuilder ? "You're building this with " : "Built by "}</span>
          <span className="font-semibold">{builder.name}</span>
        </span>
      </p>
    );
  return <p className="mt-1 text-sm opacity-90">A deck shared with you.</p>;
}

/** The More menu, grouped under headings (Nov 21, 2026): one flat list of 19 had grown too long to scan. */
function moreGroups(ed: Editor): MoreGroup[] {
  const { readOnly, ownerOnly, guest, userId, panel, setPanel, suggestions, visibility } = ed;
  const item = (key: Parameters<typeof setPanel>[0] & string, label: string) => ({ key, label, active: panel === key, onPick: () => setPanel(key) });
  return [
    {
      title: "Build",
      items: [
        ...(readOnly ? [] : [item("scan", "Scan cards with the camera")]),
        ...(readOnly ? [] : [item("import", "Import a list")]),
        ...(readOnly ? [] : [item("lands", "Auto build land base")]),
        ...(readOnly || !ed.collection.tracking ? [] : [{ key: "owned-printings", label: "Use printings I own", active: false, onPick: ed.switchToOwned }]),
        ...(ownerOnly ? [] : [item("cutter", "Smart Cutter")]),
        ...(userId ? [item("packages", "Packages")] : []),
      ],
    },
    {
      title: "Review",
      items: [
        item("stats", "Stats"),
        {
          key: "compare",
          label: "Compare with another deck",
          active: panel === "compare",
          onPick: () => {
            ed.setCompareWith(null);
            setPanel("compare");
          },
        },
        item("similar", "Similar decks"),
        ...(ownerOnly || guest ? [] : [item("history", "History")]),
      ],
    },
    {
      title: "Play & friends",
      items: [
        // Phones: the banner keeps only the main buttons, so these header buttons are listed here instead.
        ...(guest ? [] : [{ key: "playtest", label: "Playtest", href: `/decks/${ed.deck.id}/playtest`, phoneOnly: true, onPick: () => {} }]),
        ...(ed.props.alpha && !guest ? [{ key: "bots", label: "Play against bots (alpha)", href: `/decks/${ed.deck.id}/table`, phoneOnly: true, onPick: () => {} }] : []),
        ...(readOnly ? [{ key: "build", label: "Build your own deck", href: userId ? "/decks" : "/try", phoneOnly: true, onPick: () => {} }] : []),
        ...(ownerOnly || guest ? [] : [{ ...item("share", `Share (${visibility === "public" ? "Public" : visibility === "unlisted" ? "Link only" : "Private"})`), phoneOnly: true }]),
        ...(ownerOnly || !userId ? [] : [item("games", "Game log")]),
        ...(readOnly || guest || !userId ? [] : [item("cobuild", "Build together")]),
        ...(suggestions.available && (!readOnly || visibility !== "private")
          ? [item("suggestions", readOnly ? "Suggest changes" : `Suggestions${suggestions.open.length ? ` (${suggestions.open.length})` : ""}`)]
          : []),
      ],
    },
    {
      title: "Deck",
      items: [
        item("export", "Export"),
        ...(readOnly ? [] : [{ key: "copy", label: ed.copying ? "Copying…" : "Make a copy", active: false, onPick: ed.copy }]),
      ],
    },
    {
      title: "Help",
      items: [
        ...(readOnly ? [] : [{ key: "tour", label: "Take the quick tour", active: ed.touring, onPick: () => ed.setTouring(true) }]),
        { key: "guide", label: "How to build a deck (new tab)", active: false, onPick: () => window.open("/guide", "_blank", "noopener") },
      ],
    },
  ];
}

/** The banner's buttons: Copy for viewers; Suggest, Search, Scan, Playtest, Cut, Share and More for builders. */
function HeroActions() {
  const ed = useEditor();
  const { readOnly, ownerOnly, guest, userId, panel, setPanel, commanders, size, deck, visibility } = ed;
  return (
    <>
      {readOnly && (
        <button type="button" className="btn btn-accent" disabled={ed.copying} onClick={ed.copy} title="A private copy in your decks, to change as you like">
          <Copy size={16} strokeWidth={2} aria-hidden />
          {ed.copying ? "Copying…" : ed.props.builder?.precon ? "Start a deck from this" : "Copy to my decks"}
        </button>
      )}
      {readOnly && (
        <Link href={userId ? "/decks" : "/try"} className="btn hidden sm:inline-flex">
          <Plus size={16} strokeWidth={2} aria-hidden />
          Build your own
        </Link>
      )}
      {!readOnly && (commanders.length > 0 || size > 0) && (
        <button
          type="button"
          className="btn btn-accent"
          data-tour="suggest"
          aria-pressed={panel === "suggest"}
          onClick={() => (panel === "suggest" ? setPanel(null) : ed.suggestOverall())}
        >
          <DnaIcon />
          Suggest<span className="hidden sm:inline"> cards</span>
        </button>
      )}
      {!readOnly && (
        <HeaderButton
          active={panel === "search"}
          title="Search every Commander card by name, rules text or Scryfall syntax"
          onClick={() => (panel === "search" ? setPanel(null) : ed.openSearch())}
        >
          <Search size={16} strokeWidth={2} aria-hidden />
          Search
        </HeaderButton>
      )}
      {!readOnly && (
        <HeaderButton className="hidden sm:inline-flex" active={panel === "scan"} title="Add cards by holding them up to your camera" onClick={() => setPanel(panel === "scan" ? null : "scan")}>
          <Camera size={16} strokeWidth={2} aria-hidden />
          Scan
        </HeaderButton>
      )}
      {guest ? (
        <Link href="/login?next=/try/save&mode=signup" className="btn btn-accent" title="Make a free account and keep this deck">
          Sign in to save
        </Link>
      ) : (
        <Link href={`/decks/${deck.id}/playtest`} data-tour="playtest" title="Goldfish this deck: shuffle, draw, mulligan and play" className="btn hidden sm:inline-flex">
          <Play size={16} strokeWidth={2} aria-hidden />
          Playtest
        </Link>
      )}
      {ed.props.alpha && !guest && <AlphaPlay deckId={deck.id} size={size} className="hidden sm:inline-flex" />}
      {!ownerOnly && size > 100 && (
        <button
          type="button"
          // Amber like other warnings: teal stays for Suggest, the one main action (Dec 5, 2026 review).
          className="btn border-amber-500/60 text-amber-700 dark:text-amber-300"
          aria-pressed={panel === "cutter"}
          onClick={() => setPanel("cutter")}
          title="Smart Cutter: what to cut, and why"
        >
          <Scissors size={16} strokeWidth={2} aria-hidden />
          Cut {size - 100}
        </button>
      )}
      {!ownerOnly && !guest && (
        <HeaderButton className="hidden sm:inline-flex" active={panel === "share"} onClick={() => setPanel(panel === "share" ? null : "share")} title="Public or private, and the deck's link">
          {/* Always says who can see it (Nov 21, 2026): "Share" alone hid where to make a deck public. */}
          <Share2 size={16} strokeWidth={2} aria-hidden />
          Share <span className="text-xs text-foreground/70">({visibility === "public" ? "Public" : visibility === "unlisted" ? "Link only" : "Private"})</span>
        </HeaderButton>
      )}
      <MoreMenu groups={moreGroups(ed)} />
    </>
  );
}

export function EditorHero() {
  const ed = useEditor();
  const { highlight, toggleHighlight, ownerOnly, guest, deck, commanders, panel, setPanel, plays } = ed;
  const price = useDeckPrice();
  return (
    <DeckHero
      genome={
        <GenomeStrip
          groups={ed.genomeGroups}
          slots={100}
          active={highlight?.startsWith("role:") ? highlight.slice(5) : null}
          onPick={(k) => k !== "other" && toggleHighlight(`role:${k}`)}
        />
      }
      coverArt={ed.coverCard?.image_art_crop}
      coverArtist={ed.coverCard?.artist}
      wide={ed.previewMode !== "docked"}
      name={deck.name}
      onRename={ownerOnly || guest ? undefined : (next) => renameDeckFromPage(deck.id, next)}
      aboutLink={!guest}
      commanders={commanders.map((l) => l.card)}
      identity={ed.identity}
      size={ed.size}
      price={price}
      backLink={!ownerOnly && !guest}
      complete={ed.complete}
      celebrate={ed.celebrate}
      plays={<PlaysLine archetype={ed.playsHeadline} text={plays.text} tags={playsTags(plays, ed.themes, ed.tagLabel)} onEdit={ownerOnly ? undefined : () => ed.setEditingPlays(true)} />}
      onOpenCommander={(i) => ed.openLine(commanders[i])}
      note={<BuilderNote />}
      status={
        <span data-tour="bracket" className="inline-flex">
          <BracketBadge
            target={ed.bracket.target}
            estimate={ed.estimate}
            size={ed.size}
            active={panel === "bracket"}
            onClick={() => setPanel(panel === "bracket" ? null : "bracket")}
          />
        </span>
      }
      actions={<HeroActions />}
    />
  );
}
