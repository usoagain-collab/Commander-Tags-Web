"use client";

import Link from "next/link";
import { GenomeStrip } from "@/components/genome-strip";
import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import type { Folder } from "@/core/decks/folders";
import { moveDeckToFolder } from "./folder-actions";
import { ManaSymbol } from "@/components/mana-cost";
import { ArtCredit } from "@/components/art-credit";
import { deleteDeck, renameDeck, setDeckVisibility } from "./actions";
import { useDeckDrop } from "./use-deck-drop";

export type DeckTile = {
  id: string;
  name: string;
  updated_at: string;
  card_count: number;
  art: string | null;
  /** Illustrator of art, for the art credit. */
  artist?: string | null;
  commander: string | null;
  identity: string[];
  /** Folders (V3): the deck's folder, or null for none. */
  folder_id?: string | null;
  /** Who can open it: the tile's Public / Private switch. */
  visibility?: "private" | "unlisted" | "public";
};

/** "3 days ago": easier to take in than a full date. */
function ago(iso: string) {
  const minutes = Math.round((Date.now() - new Date(iso).getTime()) / 60000);
  if (minutes < 2) return "just now";
  if (minutes < 60) return `${minutes} min ago`;
  const hours = Math.round(minutes / 60);
  if (hours < 24) return `${hours} hour${hours === 1 ? "" : "s"} ago`;
  const days = Math.round(hours / 24);
  if (days < 60) return `${days} day${days === 1 ? "" : "s"} ago`;
  return new Date(iso).toLocaleDateString();
}

const WUBRG = ["W", "U", "B", "R", "G"];

export function DeckRow({ deck, folders }: { deck: DeckTile; folders?: Folder[] }) {
  const [mode, setMode] = useState<"view" | "rename" | "confirm-delete" | "folder">("view");
  const router = useRouter();
  const [moving, startMove] = useTransition();
  const [moveError, setMoveError] = useState<string | null>(null);
  const [renameNote, setRenameNote] = useState<string | null>(null);
  const [visibility, setVisibility] = useState(deck.visibility ?? "private");
  const [visError, setVisError] = useState<string | null>(null);
  const [savingVis, startVis] = useTransition();
  const drop = useDeckDrop(deck.id);
  const pips = WUBRG.filter((c) => deck.identity.includes(c));

  return (
    <li
      {...drop.handlers}
      className={`panel card-lift flex flex-col overflow-hidden ${drop.over ? "outline-2 outline-dashed outline-accent" : ""}`}
    >
      <Link href={`/decks/${deck.id}`} className="relative block aspect-[16/8] overflow-hidden bg-panel-raised">
        {deck.art ? (
          <img src={deck.art} alt="" loading="lazy" className="h-full w-full object-cover object-[center_25%]" />
        ) : (
          <span className="m-3 flex h-[calc(100%-1.5rem)] items-start justify-center rounded-lg border border-dashed border-accent/50 px-4 pt-3 text-center text-sm font-medium text-accent">
            + Choose a commander
          </span>
        )}
        <span aria-hidden className="absolute inset-0 bg-gradient-to-t from-panel via-panel/30 to-transparent" />
        <span className="absolute inset-x-0 bottom-0 px-4 pb-2">
          <span className="display line-clamp-2 block text-xl leading-tight">{deck.name}</span>
          {deck.commander && <span className="mt-0.5 block truncate text-sm opacity-85">{deck.commander}</span>}
          {deck.art && <ArtCredit inline artists={[deck.artist]} className="mt-0.5 truncate" />}
        </span>
      </Link>

      {/* One line on every tile: the time shortens rather than pushing Rename and Delete onto a second line. */}
      <div className="flex min-h-11 items-center gap-x-3 px-4 pb-2 text-sm">
        {pips.length > 0 && (
          <span className="inline-flex gap-0.5">
            {pips.map((c) => (
              <ManaSymbol key={c} symbol={c} size={16} />
            ))}
          </span>
        )}
        <span className={`shrink-0 ${deck.card_count === 100 ? "font-semibold text-green-400" : "font-medium"}`}>{deck.card_count} / 100</span>
        <span className="min-w-0 truncate opacity-70" suppressHydrationWarning>
          {ago(deck.updated_at)}
        </span>
        {mode === "view" && (
          <span className="ml-auto flex shrink-0 gap-1">
            {folders && folders.length > 0 && (
              <button onClick={() => setMode("folder")} className="min-h-9 px-1.5 opacity-75 hover:opacity-100" title="Move to a folder">
                Folder
              </button>
            )}
            <button onClick={() => setMode("rename")} className="min-h-9 px-1.5 opacity-75 hover:opacity-100">
              Rename
            </button>
            <button onClick={() => setMode("confirm-delete")} className="min-h-9 px-1.5 text-red-400 opacity-90 hover:opacity-100">
              Delete
            </button>
          </span>
        )}
      </div>

      {/* Public / private in one tap (Nov 21, 2026). "Link only" (unlisted) is still picked under Share on the deck page;
          from here a tap makes it public. Its own row, so it never squeezes Rename and Delete. */}
      <div className="flex flex-wrap items-center gap-2 px-4 pb-2 text-sm">
        <button
          type="button"
          role="switch"
          aria-checked={visibility === "public"}
          disabled={savingVis}
          onClick={() => {
            const before = visibility;
            const to = visibility === "public" ? "private" : "public";
            setVisibility(to);
            startVis(async () => {
              const res = await setDeckVisibility(deck.id, to);
              if ("error" in res) {
                setVisibility(before);
                setVisError(res.error);
              } else setVisError(null);
            });
          }}
          title={visibility === "public" ? "Anyone can find and open this deck. Tap to make it private." : "Tap to make this deck public, so others can find it in Browse."}
          className={`inline-flex min-h-11 items-center gap-2 rounded-full border px-3 ${
            visibility === "public" ? "border-accent/60 bg-accent/15 text-accent" : "border-foreground/20 opacity-85 hover:bg-foreground/10"
          }`}
        >
          <span aria-hidden className={`relative h-4 w-7 rounded-full transition-colors ${visibility === "public" ? "bg-accent" : "bg-foreground/25"}`}>
            <span className={`absolute top-0.5 h-3 w-3 rounded-full bg-background transition-[left] ${visibility === "public" ? "left-3.5" : "left-0.5"}`} />
          </span>
          {visibility === "public" ? "Public" : visibility === "unlisted" ? "Link only" : "Private"}
        </button>
        <span className="text-xs opacity-65">
          {visibility === "public" ? "Shown in Browse" : visibility === "unlisted" ? "Only people with the link" : "Only you"}
        </span>
        {visError && <p role="alert" className="basis-full text-amber-400">{visError}</p>}
      </div>

      {/* Design refresh (option E): the progress bar as a 100-slot genome strip. Role colors would need each card's tags,
          which this page doesn't load, so the stripes show how full the deck is. */}
      <div aria-hidden className="mx-4 mb-3">
        <GenomeStrip
          height={6}
          slots={100}
          groups={[
            {
              key: "cards",
              label: "Cards",
              color: deck.card_count === 100 ? "var(--color-green-400)" : "var(--accent)",
              count: Math.min(100, deck.card_count),
            },
          ]}
        />
      </div>

      {drop.status && (
        <p
          aria-live="polite"
          className={`px-4 pb-2 text-sm ${drop.status.tone === "warn" ? "text-amber-400" : drop.status.tone === "ok" ? "text-green-400" : "opacity-75"}`}
        >
          {drop.status.text}
        </p>
      )}

      {mode === "rename" && (
        <form
          action={renameDeck}
          onSubmit={(e) => {
            // An empty name would quietly keep the old one: say so instead of closing.
            const name = new FormData(e.currentTarget).get("name");
            if (typeof name !== "string" || !name.trim()) {
              e.preventDefault();
              setRenameNote("A deck needs a name. Type one, or Cancel to keep the current name.");
              return;
            }
            setRenameNote(null);
            setMode("view");
          }}
          className="flex flex-wrap gap-2 px-4 pb-3"
        >
          <input type="hidden" name="id" value={deck.id} />
          <input
            name="name"
            aria-label="New deck name"
            defaultValue={deck.name}
            maxLength={120}
            autoFocus
            className="min-h-10 min-w-0 flex-1 rounded-lg border border-foreground/20 bg-transparent px-2"
          />
          <button className="btn btn-accent">Save</button>
          <button type="button" onClick={() => { setMode("view"); setRenameNote(null); }} className="px-1 text-sm opacity-75">
            Cancel
          </button>
          {renameNote && <p role="alert" className="basis-full text-sm text-amber-400">{renameNote}</p>}
        </form>
      )}

      {mode === "folder" && folders && (
        <div className="flex flex-wrap items-center gap-2 px-4 pb-3 text-sm">
          <label className="flex min-w-0 flex-1 items-center gap-2">
            <span className="shrink-0">Folder</span>
            <select
              defaultValue={deck.folder_id ?? ""}
              disabled={moving}
              autoFocus
              onChange={(e) => {
                const to = e.target.value || null;
                startMove(async () => {
                  const res = await moveDeckToFolder(deck.id, to);
                  if ("error" in res) return setMoveError(res.error);
                  setMoveError(null);
                  setMode("view");
                  router.refresh();
                });
              }}
              className="min-h-10 min-w-0 flex-1 rounded-lg border border-foreground/20 bg-background px-2"
            >
              <option value="">No folder</option>
              {folders.map((f) => (
                <option key={f.id} value={f.id}>
                  {f.name}
                </option>
              ))}
            </select>
          </label>
          <button type="button" onClick={() => { setMode("view"); setMoveError(null); }} className="min-h-10 px-2 opacity-80">
            Done
          </button>
          {moveError && <p role="alert" className="basis-full text-amber-400">{moveError}</p>}
        </div>
      )}

      {mode === "confirm-delete" && (
        <form action={deleteDeck} className="flex flex-wrap items-center gap-2 px-4 pb-3 text-sm">
          <input type="hidden" name="id" value={deck.id} />
          <span>Delete this deck for good?</span>
          <button className="min-h-10 rounded-lg bg-red-600 px-3 font-medium text-white">Delete</button>
          <button type="button" onClick={() => setMode("view")} className="min-h-10 px-2 opacity-80">
            Keep it
          </button>
        </form>
      )}
    </li>
  );
}
