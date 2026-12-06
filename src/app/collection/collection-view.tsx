"use client";

// The collection page (v2): every printing you own, as a Visual grid, Stacks or Text, grouped and sorted, with a
// card sheet per card (printings, finishes, counts). Add cards one at a time or import an export from Moxfield,
// Archidekt, ManaBox or a plain list, keeping each line's printing; export it again as CSV. Decks then mark the
// cards you own (green = that printing, orange = another one) and price only what you don't.
import { priceCard, priceCards, readPriceSource } from "@/core/deck/store-prices";
import { useEffect, useMemo, useState } from "react";
import { useTagViewPrefs } from "@/app/decks/[id]/deck-toolbar";
import { rowUnitPrice } from "@/core/deck/collection";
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
import type { OwnedChange, OwnedTarget } from "@/core/deck/collection";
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
import { BinderPages, CustomizeLocation, LocationHeader, NewLocation, SIZE_COLUMNS, SIZE_STACK } from "./locations-ui";
import { downloadCsv, importCollection } from "./import-collection";
import { TradeChips, TradeRuleEditor } from "./trade-ui";
import { useTradeView } from "./use-trade-view";
import { describeRule } from "@/core/deck/trade-rules";
import type { CollectionLocation } from "@/core/deck/locations";
import { ScanCards } from "./scan-cards";
import { DropTray, HowMany, MoveMenu, SelectBar } from "./move-ui";
import { Heading, Tile, Pocket, Stack, TextRow, ImportPanel } from "./collection-parts";
import { money } from "./collection-parts";
import { useCollectionMoves } from "./collection-moves";
import { COLLECTION_DEFAULTS, collectionPanels, useCollectionLayout } from "./collection-layout";
import { NarrowStack, PanelShell, useFrameOps } from "@/components/panel-layout/panel-shell";
import { LayoutMenu } from "@/components/panel-layout/layout-menu";
import { gridStyle, stackStyle } from "@/core/layout/card-size";
import { Camera } from "@/components/icons/camera";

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
  // A place or a trade binder (migration 0072); trade binders show the copies their rule matches.
  const loc = locations.all.find((l) => l.id === where) ?? null;
  const view: LocationView = loc || where === "unsorted" || (where === "trade" && locations.tradeReady) ? where : "all";
  const addTo = locationForAdds(view, locations.trade);
  const [ruleEditor, setRuleEditor] = useState<{ binder?: CollectionLocation } | null>(null);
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
  // Movable panels and card size (M5b).
  const panelLayout = useCollectionLayout(tagView, updateTagView);
  const [hovered, setHovered] = useState<CollectionItem | null>(null);
  const [liveSize, setLiveSize] = useState<number | null>(null);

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

  const trade = useTradeView({ collection, locations, cards, priceSource, where: view, setMessage });
  const save = async (changes: OwnedChange[]) => {
    const failed = await collection.setMany(changes);
    if (failed) setMessage(failed);
  };

  const inView = trade.isTradeView ? trade.viewRows(collection.rows) : rowsIn(collection.rows, view);
  const listed = collectionItems(inView, priceCards(cards, priceSource), prefs.perCard, filter, priceSource).filter((it) => matchesQuery(it, query));
  // Card language (v2): pictures in your language where that printing exists in it.
  const cardLang = readCardLang(tagView);
  const localize = useLocalized(cardLang, listed.slice(0, limit).map((it) => printingIdFromImage(it.image)));
  const items = cardLang === "en" ? listed : listed.map((it) => ({ ...it, image: localize({ ...it.card, image_normal: it.image }).image_normal }));
  const sections = collectionSections(items, shownPrefs.group, shownPrefs.sort);
  const ordered = sections.flatMap((s) => s.items);
  const byKey = new Map(ordered.map((it) => [it.key, it]));
  const itemsOf = (keys: string[]) => keys.flatMap((k) => byKey.get(k) ?? []);
  const mv = useCollectionMoves({ collection, locations, itemsOf, setMessage, setOpen, canMove: !trade.isTradeView });
  const { selecting, setSelecting, selected, setSelected, menu, setMenu, dragging, moveAfterNew, setMoveAfterNew, asking, setAsking, endSelect, closeMenu, selectedItems } = mv;
  const { moveKeys, commitMove, dropOn } = mv;
  const bind = (it: CollectionItem) => ({ ...mv.bind(it), onMouseEnter: () => setHovered(it) });
  const known = collection.rows.filter((r) => cards[r.oracle_id]);
  const copies = known.reduce((s, r) => s + r.quantity, 0);
  const value = known.reduce((s, r) => s + r.quantity * rowUnitPrice(r, priceCard(cards[r.oracle_id], priceSource).price_usd, priceSource), 0);
  const unknownCopies = known.filter((r) => !r.printing_id).reduce((s, r) => s + r.quantity, 0);
  const distinct = new Set(known.map((r) => r.oracle_id)).size;
  const counts = copiesByLocation(known);
  const knownHere = inView.filter((r) => cards[r.oracle_id]);
  const valueHere = knownHere.reduce((s, r) => s + r.quantity * rowUnitPrice(r, priceCard(cards[r.oracle_id], priceSource).price_usd, priceSource), 0);
  const size = loc?.style.size ?? "medium";
  // Outside a binder the size slider decides; inside one, the binder's own card size wins.
  const sized = !loc && (shownPrefs.view === "grid" || shownPrefs.view === "stacks") ? shownPrefs.view : null;
  const cardWidth = sized ? (liveSize ?? panelLayout.cardSize(sized)) : null;
  const shownCount = sections.reduce((n, s) => n + s.items.length, 0);

  const exportCsv = () => downloadCsv(known, cards);

  const tradeChips = trade.enabled && <TradeChips binders={locations.trade} counts={trade.counts} total={trade.total} view={view} onView={setWhere} onNew={() => setRuleEditor({})} />;
  // The movable panels (M5b). The preview is for a mouse, so phones never get it.
  const panels = collectionPanels({
    summary: { distinct, copies, value, unknownCopies, onUnknown: () => setFilter("unknown") },
    binders: locations.ready ? { locations: locations.list, counts, total: copies, view, onView: setWhere, onNew: () => setNewLocation(true), onDropCards: dropOn, extra: tradeChips } : null,
    toolbar: {
      prefs: shownPrefs,
      setPrefs,
      layout,
      layouts: loc ? LAYOUT_LABELS : VIEW_LABELS,
      setLayout,
      filter,
      setFilter,
      query,
      setQuery,
      selecting,
      onSelect: () => (selecting ? endSelect() : setSelecting(true)),
    },
    size: sized && {
      value: panelLayout.cardSize(sized),
      auto: sized === "grid" ? 150 : 190,
      onLive: setLiveSize,
      onChange: (px) => {
        setLiveSize(null);
        panelLayout.setCardSize(sized, px);
      },
    },
    preview: { item: hovered, onOpen: (it) => setOpen(it.card) },
  });
  const layoutOps = useFrameOps(panelLayout.layout, new Set(panels.map((p) => p.id)), panelLayout.setLayout);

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
                : panelLayout.layout.place.summary === "hidden"
                  ? `${distinct} different cards`
                  : "Every card you own, by printing."}
          </p>
        </div>
        <div className="flex w-full flex-wrap items-center gap-2 sm:w-auto">
          <AddCardBox
            label="Add a card to your collection"
            onPick={(card) => {
              setCards((c) => ({ ...c, [card.oracle_id]: card }));
              setOpen(card);
            }}
          />
          <button type="button" onClick={() => setScanning(true)} className="btn btn-accent min-h-11 px-4" title="Add cards by holding them up to your camera">
            <Camera size={16} aria-hidden />
            Scan cards
          </button>
          <button type="button" aria-expanded={importOpen} onClick={() => setImportOpen((o) => !o)} className={`btn min-h-11 px-4 ${importOpen ? "border-accent" : ""}`}>
            ⤓ Import
          </button>
          {known.length > 0 && (
            <button type="button" onClick={exportCsv} className="btn min-h-11 px-4">
              ⤒ Export CSV
            </button>
          )}
          {known.length > 0 && (
            <LayoutMenu breakpoint="lg" panels={panels} ops={layoutOps} isDefault={panelLayout.isDefault} onReset={panelLayout.resetLayout} className="min-h-11 px-4" />
          )}
        </div>
      </div>
      <p className="mt-2 hidden text-xs opacity-60 sm:block">Tip: drag a card image from a Scryfall tab onto this page to add that printing.</p>

      <CardDropTarget
        label={loc && loc.kind !== "trade" ? `Add to ${loc.name}` : "Add to your collection"}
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
        onImport={(text, mode) => importCollection({ api, text, mode, collection, addTo, copies, setMessage })}
      />
      {message && (
        <p aria-live="polite" className="mt-2 text-sm opacity-85">
          {message}
        </p>
      )}

      {known.length > 0 && (
        <PanelShell breakpoint="lg" panels={panels} layout={panelLayout.layout} onLayout={panelLayout.setLayout} standardWidths={COLLECTION_DEFAULTS.widths} className="mt-5">
          <NarrowStack breakpoint="lg" panels={panels.filter((p) => p.id !== "preview")} layout={panelLayout.layout} onLayout={panelLayout.setLayout} />
          {loc && <LocationHeader loc={loc} cards={cards} copies={knownHere.reduce((n, r) => n + r.quantity, 0)} value={money(valueHere)} onCustomize={() => setCustomizing(true)} rule={loc.rule && describeRule(loc.rule)} />}
          {view === "trade" && <h2 className="display mt-4 text-2xl">For trade</h2>}
          <p className="mt-2 text-sm opacity-70">
            {shownCount === 0 ? "Nothing matches." : `${shownCount} ${prefs.perCard ? "cards" : "printings"}${shownCount > limit ? `, showing ${limit}` : ""}`}
            {locations.list.length > 0 && !selecting && !trade.isTradeView && (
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
              <div style={stackStyle(cardWidth)} className={`gap-x-4 ${cardWidth ? "" : SIZE_STACK[size]}`}>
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
                    <ul style={gridStyle(cardWidth)} className={`grid gap-2.5 ${cardWidth ? "" : SIZE_COLUMNS[size]}`}>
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
        </PanelShell>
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
          onTrade={trade.enabled ? trade.setRowTrade : undefined}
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
          canMove={!trade.isTradeView}
          onTrade={trade.enabled ? (on) => void trade.markItems(selectedItems, on) : undefined}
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
          onTrade={trade.enabled ? (on) => (setMenu(null), void trade.markItems(itemsOf(menu.keys), on)) : undefined}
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
          locations={loc.kind === "trade" ? locations.trade : locations.list}
          names={locations.all}
          onRules={loc.kind === "trade" ? () => setRuleEditor({ binder: loc }) : undefined}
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
      {ruleEditor && (
        <TradeRuleEditor
          binder={ruleEditor.binder}
          names={locations.all}
          count={(rule) => trade.countRule(rule, ruleEditor.binder?.id)}
          onClose={() => setRuleEditor(null)}
          onSave={async (name, rule) => {
            const b = ruleEditor.binder;
            const made = b ? await locations.update(b.id, { name, rule }) : await locations.create(name, "trade", rule);
            if (typeof made === "string") return made;
            setRuleEditor(null);
            if (made) setWhere(made.id);
            return null;
          }}
        />
      )}
    </main>
  );
}
