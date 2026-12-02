"use client";

// The collection page (v2): every printing you own, as a Visual grid, Stacks or Text, grouped and sorted, with a
// card sheet per card (printings, finishes, counts). Add cards one at a time or import an export from Moxfield,
// Archidekt, ManaBox or a plain list, keeping each line's printing; export it again as CSV. Decks then mark the
// cards you own (green = that printing, orange = another one) and price only what you don't.
import { priceCard, priceCards, readPriceSource } from "@/core/deck/store-prices";
import { useEffect, useMemo, useState } from "react";
import { useTagViewPrefs } from "@/app/decks/[id]/deck-toolbar";
import { exportCollectionCsv, parseCollection, rowUnitPrice } from "@/core/deck/collection";
import {
  collectionItems,
  collectionSections,
  matchesQuery,
  readCollectionPrefs,
  type CollectionFilter,
  type CollectionItem,
  type CollectionPrefs,
} from "@/core/deck/collection-view";
import { VIEW_LABELS } from "@/core/deck/grouping";
import type { CardSummary } from "@/core/deck/model";
import { readCardLang } from "@/core/deck/card-language";
import { printingIdFromImage } from "@/core/deck/printing";
import { useCollection } from "@/lib/deck/use-collection";
import type { OwnedTarget } from "@/core/deck/collection";
import { useLocalized } from "@/lib/deck/use-localized";
import { browserApi } from "@/api/browser";
import { AddCardBox } from "@/components/add-card-box";
import { CardDropTarget } from "@/components/card-drop-target";
import { finishFor, infoOf } from "@/core/deck/collection-targets";
import {
  LAYOUT_LABELS,
  copiesByLocation,
  locationForAdds,
  locationName,
  movableCopies,
  rowsIn,
  type LocationLayout,
  type LocationView,
} from "@/core/deck/locations";
import { useLocations } from "@/lib/deck/use-locations";
import { CollectionSheet } from "./collection-sheet";
import { BinderPages, CustomizeLocation, LocationBar, LocationHeader, NewLocation, SIZE_COLUMNS, SIZE_STACK } from "./locations-ui";
import { resolveImport } from "./import-collection";
import { ScanCards } from "./scan-cards";
import { DropTray, HowMany, MoveMenu, SelectBar } from "./move-ui";
import { Toolbar, Heading, Tile, Pocket, Stack, TextRow, ImportPanel } from "./collection-parts";
import { money } from "./collection-parts";
import { useCollectionMoves } from "./collection-moves";

const PAGE = 200;

/** The one location every row is in (null = Unsorted), or undefined when they're spread out. */
const placeOf = (items: CollectionItem[]) => {
  const at = new Set(items.flatMap((it) => it.rows.map((r) => r.location_id ?? null)));
  return at.size === 1 ? [...at][0] : undefined;
};

export function CollectionView({ userId, savedTagView, initialQuery }: { userId: string; savedTagView: Record<string, unknown>; initialQuery: string }) {
  const api = browserApi();
  const collection = useCollection(userId);
  const [tagView, updateTagView] = useTagViewPrefs(savedTagView, userId);
  const prefs = readCollectionPrefs(tagView.collection);
  // Prices from your chosen store (Settings → Prices).
  const priceSource = readPriceSource(tagView);
  const savePrefs = (patch: Partial<CollectionPrefs>) => updateTagView({ collection: { ...prefs, ...patch } });
  // Binders and boxes (migration 0067): one open at a time, each with its own look and layout.
  const locations = useLocations(userId);
  const [where, setWhere] = useState<LocationView>("all");
  const [newLocation, setNewLocation] = useState(false);
  const [customizing, setCustomizing] = useState(false);
  const loc = locations.list.find((l) => l.id === where) ?? null;
  const view: LocationView = loc || where === "unsorted" ? where : "all";
  const addTo = locationForAdds(view);
  const layout: LocationLayout = loc ? loc.style.layout : prefs.view;
  // Inside a binder, view / group / sort belong to that binder; One per card stays one setting for the whole page.
  const shownPrefs: CollectionPrefs = loc ? { ...prefs, view: layout === "pages" ? "grid" : layout, group: layout === "pages" ? "none" : loc.style.group, sort: loc.style.sort } : prefs;
  const setPrefs = (patch: Partial<CollectionPrefs>) => {
    if (!loc) return savePrefs(patch);
    const { perCard, ...rest } = patch;
    if (perCard !== undefined) savePrefs({ perCard });
    if (Object.keys(rest).length) void locations.update(loc.id, { style: { ...(rest.view ? { layout: rest.view } : {}), ...(rest.group ? { group: rest.group } : {}), ...(rest.sort ? { sort: rest.sort } : {}) } }).then((m) => m && setMessage(m));
  };
  const setLayout = (l: LocationLayout) => (loc ? void locations.update(loc.id, { style: { layout: l } }).then((m) => m && setMessage(m)) : l !== "pages" && savePrefs({ view: l }));

  const [cards, setCards] = useState<Record<string, CardSummary>>({});
  const [filter, setFilter] = useState<CollectionFilter>("all");
  const [query, setQuery] = useState(initialQuery);
  const [limit, setLimit] = useState(PAGE);
  const [open, setOpen] = useState<CardSummary | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [importOpen, setImportOpen] = useState(false);
  const [scanning, setScanning] = useState(false);

  // Card details for every card you own (names, types, default images), fetched once per new card.
  const ids = useMemo(() => [...new Set(collection.rows.map((r) => r.oracle_id))], [collection.rows]);
  useEffect(() => {
    const missing = ids.filter((id) => !cards[id]);
    if (!missing.length) return;
    let live = true;
    api.cards.summaries(missing)
      .then((list) => live && setCards((c) => ({ ...c, ...Object.fromEntries(list.map((x) => [x.oracle_id, x])) })))
      .catch((e: Error) => live && setMessage(e.message));
    return () => {
      live = false;
    };
  }, [ids, cards, api]);

  const save = async (changes: { target: OwnedTarget; quantity: number }[]) => {
    const failed = await collection.setMany(changes);
    if (failed) setMessage(failed);
  };

  const inView = rowsIn(collection.rows, view);
  const listed = collectionItems(inView, priceCards(cards, priceSource), prefs.perCard, filter, priceSource).filter((it) => matchesQuery(it, query));
  // Card language (v2): pictures in your language where that printing exists in it.
  const cardLang = readCardLang(tagView);
  const localize = useLocalized(cardLang, listed.slice(0, limit).map((it) => printingIdFromImage(it.image)));
  const items = cardLang === "en" ? listed : listed.map((it) => ({ ...it, image: localize({ ...it.card, image_normal: it.image }).image_normal }));
  const sections = collectionSections(items, shownPrefs.group, shownPrefs.sort);
  const ordered = sections.flatMap((s) => s.items);
  const byKey = new Map(ordered.map((it) => [it.key, it]));
  const itemsOf = (keys: string[]) => keys.flatMap((k) => byKey.get(k) ?? []);
  const mv = useCollectionMoves({ collection, locations, itemsOf, setMessage, setOpen });
  const { selecting, setSelecting, selected, setSelected, menu, setMenu, dragging, moveAfterNew, setMoveAfterNew, asking, setAsking, endSelect, closeMenu, selectedItems } = mv;
  const { moveKeys, commitMove, bind, dropOn } = mv;
  const known = collection.rows.filter((r) => cards[r.oracle_id]);
  const copies = known.reduce((s, r) => s + r.quantity, 0);
  const value = known.reduce((s, r) => s + r.quantity * rowUnitPrice(r, priceCard(cards[r.oracle_id], priceSource).price_usd, priceSource), 0);
  const unknownCopies = known.filter((r) => !r.printing_id).reduce((s, r) => s + r.quantity, 0);
  const distinct = new Set(known.map((r) => r.oracle_id)).size;
  const counts = copiesByLocation(known);
  const knownHere = inView.filter((r) => cards[r.oracle_id]);
  const valueHere = knownHere.reduce((s, r) => s + r.quantity * rowUnitPrice(r, priceCard(cards[r.oracle_id], priceSource).price_usd, priceSource), 0);
  const size = loc?.style.size ?? "medium";
  const shownCount = sections.reduce((n, s) => n + s.items.length, 0);

  const exportCsv = () => {
    const url = URL.createObjectURL(new Blob([exportCollectionCsv(known, (id) => cards[id]?.name)], { type: "text/csv" }));
    const a = document.createElement("a");
    a.href = url;
    a.download = "deck-genome-collection.csv";
    a.click();
    URL.revokeObjectURL(url);
  };

  // Draw at most `limit` items, section by section.
  let left = limit;
  const drawn = sections
    .map((s) => {
      const take = s.items.slice(0, Math.max(0, left));
      left -= take.length;
      return { ...s, items: take };
    })
    .filter((s) => s.items.length);

  return (
    <main className={`mx-auto max-w-[1800px] px-4 py-8 sm:px-6 ${selecting || dragging ? "pb-40" : ""}`}>
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="display text-3xl">Collection</h1>
          <p className="mt-1 opacity-85">
            {!collection.loaded
              ? collection.error
                ? `Couldn't load your collection: ${collection.error}`
                : "Loading…"
              : known.length === 0
                ? "Track the cards you own. Your decks then mark which ones you have, and price only what you still need."
                : `${distinct} different cards · ${copies} copies · about ${money(value)}`}
          </p>
          {unknownCopies > 0 && (
            <button type="button" onClick={() => setFilter("unknown")} className="mt-1 min-h-9 text-left text-sm text-gold hover:underline">
              {unknownCopies} {unknownCopies === 1 ? "copy has" : "copies have"} no printing yet. Show them ›
            </button>
          )}
        </div>
        <div className="flex w-full flex-wrap items-center gap-2 sm:w-auto">
          <AddCardBox
            label="Add a card to your collection"
            onPick={(card) => {
              setCards((c) => ({ ...c, [card.oracle_id]: card }));
              setOpen(card);
            }}
          />
          <button type="button" onClick={() => setScanning(true)} className="btn btn-gold min-h-11 px-4" title="Add cards by holding them up to your camera">
            📷 Scan cards
          </button>
          <button type="button" aria-expanded={importOpen} onClick={() => setImportOpen((o) => !o)} className={`btn min-h-11 px-4 ${importOpen ? "border-gold" : ""}`}>
            ⤓ Import
          </button>
          {known.length > 0 && (
            <button type="button" onClick={exportCsv} className="btn min-h-11 px-4">
              ⤒ Export CSV
            </button>
          )}
        </div>
      </div>
      <p className="mt-2 hidden text-xs opacity-60 sm:block">Tip: drag a card image from a Scryfall tab onto this page to add that printing.</p>

      <CardDropTarget
        label={loc ? `Add to ${loc.name}` : "Add to your collection"}
        hint="Drop it anywhere: one copy of that printing"
        onMessage={setMessage}
        onCard={async (card, printing) => {
          setCards((c) => ({ ...c, [card.oracle_id]: card }));
          const target: OwnedTarget = printing
            ? { oracle_id: card.oracle_id, printing_id: printing.id, finish: finishFor(printing, printing.foil), printing_info: infoOf(printing), location_id: addTo }
            : { oracle_id: card.oracle_id, printing_id: null, finish: "nonfoil", printing_info: null, location_id: addTo };
          const have = collection.rowOf(target)?.quantity ?? 0;
          const failed = await collection.setMany([{ target, quantity: have + 1 }]);
          const where = printing ? ` (${printing.set.toUpperCase()} #${printing.number})` : " (printing unknown)";
          setMessage(failed ?? `Added ${card.name}${where}. You have ${have + 1} of that one.`);
        }}
      />

      {scanning && (
        <ScanCards
          locations={locations.list}
          startIn={addTo}
          createLocation={locations.create}
          add={collection.add}
          onCard={(card) => setCards((c) => (c[card.oracle_id] ? c : { ...c, [card.oracle_id]: card }))}
          onClose={(into) => {
            setScanning(false);
            if (into) setWhere(into);
          }}
        />
      )}

      <ImportPanel
        open={importOpen || (collection.loaded && known.length === 0)}
        onClose={known.length > 0 ? () => setImportOpen(false) : undefined}
        onImport={async (text, mode) => {
          const { cards: parsed, skipped } = parseCollection(text);
          if (parsed.length === 0) return "Nothing to import: paste a collection export or a list like “4 Lightning Bolt”.";
          if (mode === "replace" && !window.confirm(`Replace your whole collection (${copies} copies) with this import?`)) return null;
          try {
            const r = await resolveImport(api, parsed, setMessage);
            if (mode === "replace") {
              const failed = await collection.clear();
              if (failed) return failed;
            }
            setMessage("Saving…");
            const changes = r.rows.map((row) => ({ target: { ...row, location_id: addTo }, quantity: row.quantity + (mode === "add" ? (collection.rowOf({ ...row, location_id: addTo })?.quantity ?? 0) : 0) }));
            const failed = await collection.setMany(changes);
            if (failed) return failed;
            setMessage(null);
            return (
              `Imported ${r.copies} ${r.copies === 1 ? "copy" : "copies"}, ${r.printed} with their printing.` +
              (r.unknown ? ` ${r.unknown} name${r.unknown === 1 ? "" : "s"} not found.` : "") +
              (skipped ? ` ${skipped} line${skipped === 1 ? "" : "s"} skipped.` : "")
            );
          } catch (e) {
            return (e as Error).message;
          }
        }}
      />
      {message && (
        <p aria-live="polite" className="mt-2 text-sm opacity-85">
          {message}
        </p>
      )}

      {known.length > 0 && locations.ready && (
        <LocationBar locations={locations.list} counts={counts} total={copies} view={view} onView={setWhere} onNew={() => setNewLocation(true)} onDropCards={dropOn} />
      )}
      {loc && <LocationHeader loc={loc} cards={cards} copies={knownHere.reduce((n, r) => n + r.quantity, 0)} value={money(valueHere)} onCustomize={() => setCustomizing(true)} />}

      {known.length > 0 && (
        <>
          <Toolbar
            prefs={shownPrefs}
            setPrefs={setPrefs}
            layout={layout}
            layouts={loc ? LAYOUT_LABELS : VIEW_LABELS}
            setLayout={setLayout}
            filter={filter}
            setFilter={setFilter}
            query={query}
            setQuery={setQuery}
            selecting={selecting}
            onSelect={() => (selecting ? endSelect() : setSelecting(true))}
          />
          <p className="mt-2 text-sm opacity-70">
            {shownCount === 0 ? "Nothing matches." : `${shownCount} ${prefs.perCard ? "cards" : "printings"}${shownCount > limit ? `, showing ${limit}` : ""}`}
            {locations.list.length > 0 && !selecting && (
              <span className="hidden sm:inline"> · Drag cards onto a binder, right-click one, or use Select to move several.</span>
            )}
          </p>
          <div className="mt-3 space-y-6">
            {loc && layout === "pages" ? (
              <BinderPages
                key={`${loc.id}|${loc.style.pockets}|${shownPrefs.sort}|${query}|${filter}`}
                items={drawn.flatMap((s) => s.items)}
                style={loc.style}
                renderPocket={(it) => <Pocket item={it} bind={bind(it)} selected={selected.has(it.key)} />}
              />
            ) : shownPrefs.view === "stacks" ? (
              <div className={`gap-x-4 ${SIZE_STACK[size]}`}>
                {drawn.map((s) => (
                  <div key={s.key} className="mb-6 break-inside-avoid">
                    <Heading section={s} show={shownPrefs.group !== "none"} />
                    <Stack items={s.items} bind={bind} selected={selected} />
                  </div>
                ))}
              </div>
            ) : (
              drawn.map((s) => (
                <section key={s.key}>
                  <Heading section={s} show={shownPrefs.group !== "none"} />
                  {shownPrefs.view === "grid" ? (
                    <ul className={`grid gap-2.5 ${SIZE_COLUMNS[size]}`}>
                      {s.items.map((it) => (
                        <li key={it.key}>
                          <Tile item={it} bind={bind(it)} selected={selected.has(it.key)} />
                        </li>
                      ))}
                    </ul>
                  ) : (
                    <ul className="panel divide-y divide-foreground/10">
                      {s.items.map((it) => (
                        <TextRow key={it.key} item={it} bind={bind(it)} selected={selected.has(it.key)} onQuantity={(q) => save([{ target: it.rows[0], quantity: q }])} />
                      ))}
                    </ul>
                  )}
                </section>
              ))
            )}
          </div>
          {shownCount > limit && (
            <button type="button" onClick={() => setLimit((n) => n + PAGE)} className="btn mt-4 min-h-11 w-full">
              Show {Math.min(PAGE, shownCount - limit)} more
            </button>
          )}
        </>
      )}

      {open && (
        <CollectionSheet
          priceSource={priceSource}
          card={open}
          rows={collection.owned.get(open.oracle_id) ?? []}
          onSet={save}
          onClose={() => setOpen(null)}
          locations={locations.ready ? locations.list : []}
          addTo={addTo}
          onCover={
            loc
              ? (row) =>
                  void locations
                    .update(loc.id, { style: { cover: { oracle_id: row.oracle_id, printing_id: row.printing_id, image_v: row.printing_info?.image_v ?? null, artist: row.printing_info?.artist ?? null } } })
                    .then((m) => setMessage(m ?? `${open.name} is now the cover of ${loc.name}.`))
              : undefined
          }
        />
      )}
      {dragging > 0 && locations.list.length > 0 && <DropTray count={dragging} locations={locations.list} onDrop={dropOn} />}
      {selecting && !dragging && (
        <SelectBar
          count={selectedItems.length}
          copies={selectedItems.reduce((n, it) => n + it.quantity, 0)}
          shown={ordered.length}
          here={selectedItems.length ? placeOf(selectedItems) : undefined}
          locations={locations.list}
          onAll={() => setSelected(new Set(ordered.map((it) => it.key)))}
          onNone={() => setSelected(new Set())}
          onMove={(to) => void moveKeys([...selected], to)}
          onNew={() => {
            setMoveAfterNew([...selected]);
            setNewLocation(true);
          }}
          onDone={endSelect}
        />
      )}
      {asking && (
        <HowMany
          toName={locationName(locations.list, asking.to)}
          lines={itemsOf(asking.keys)
            .map((it) => ({ key: it.key, name: `${it.card.name}${prefs.perCard ? "" : ` · ${it.label}`}`, image: it.image, max: movableCopies(it.rows, asking.to) }))
            .filter((l) => l.max > 0)}
          onCancel={() => setAsking(null)}
          onConfirm={(counts) => {
            const { keys, to } = asking;
            setAsking(null);
            void commitMove(keys, to, counts);
          }}
        />
      )}
      {menu && (
        <MoveMenu
          x={menu.x}
          y={menu.y}
          title={menu.keys.length === 1 ? (byKey.get(menu.keys[0])?.card.name ?? "Card") : `${menu.keys.length} selected cards`}
          count={menu.keys.length}
          here={placeOf(itemsOf(menu.keys))}
          locations={locations.list}
          onMove={(to) => void moveKeys(menu.keys, to)}
          onNew={() => {
            setMoveAfterNew(menu.keys);
            setMenu(null);
            setNewLocation(true);
          }}
          onOpen={
            menu.keys.length === 1
              ? () => {
                  const it = byKey.get(menu.keys[0]);
                  setMenu(null);
                  if (it) setOpen(it.card);
                }
              : undefined
          }
          onSelect={
            selecting
              ? undefined
              : () => {
                  setSelecting(true);
                  setSelected(new Set(menu.keys));
                  setMenu(null);
                }
          }
          onClose={closeMenu}
        />
      )}
      {newLocation && (
        <NewLocation
          locations={locations.list}
          onClose={() => {
            setNewLocation(false);
            setMoveAfterNew(null);
          }}
          onCreate={async (name, kind) => {
            const made = await locations.create(name, kind);
            if (typeof made === "string") return made;
            setNewLocation(false);
            if (moveAfterNew) {
              // Made from a Move to menu: put the cards in, stay where you are.
              await moveKeys(moveAfterNew, made.id);
              setMoveAfterNew(null);
            } else setWhere(made.id);
            return null;
          }}
        />
      )}
      {loc && customizing && (
        <CustomizeLocation
          loc={loc}
          locations={locations.list}
          cards={cards}
          copies={counts.get(loc.id) ?? 0}
          onSave={(patch) => locations.update(loc.id, patch)}
          onMove={(step) => void locations.reorder(loc.id, step).then((m) => m && setMessage(m))}
          onDelete={async () => {
            const r = await locations.remove(loc.id);
            if (typeof r === "string") return setMessage(r);
            setCustomizing(false);
            setWhere("all");
            collection.reload();
            setMessage(`Deleted ${loc.name}.${r ? ` Its ${r} ${r === 1 ? "copy is" : "copies are"} in Unsorted now.` : ""}`);
          }}
          onClose={() => setCustomizing(false)}
        />
      )}
    </main>
  );
}
