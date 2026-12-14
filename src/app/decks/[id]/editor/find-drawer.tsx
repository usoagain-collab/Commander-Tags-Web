"use client";

// Find cards (Nov 11, 2026): one drawer with the Suggested and Search tabs. Loaded only when opened (refactor M5a).
import { browserApi } from "@/api/browser";
import { copiesByCard, ownedCopies } from "@/core/deck/collection";
import { themeGroups, type PoolCard } from "@/core/suggest/score";
import { isLand } from "@/core/tags/roles";
import { cardKeys } from "@/core/tags/themes";
import { FindCards } from "../find-cards";
import { CardSearch } from "../card-search";
import { SuggestPanel } from "../suggest-panel";
import { useEditor } from "./context";

// Kept for the visit: your other decks don't change while this page is open.
let otherDecks: { key: string; copies: Promise<Map<string, number>> } | null = null;
function loadInOtherDecks(userId: string, deckId: string) {
  const key = `${userId}|${deckId}`;
  if (otherDecks?.key !== key) {
    const copies = browserApi()
      .decks.copiesInOtherDecks(userId, deckId)
      .then(({ data, error }) => {
        if (error) throw error;
        return copiesByCard(data ?? []);
      });
    copies.catch(() => (otherDecks = null));
    otherDecks = { key, copies };
  }
  return otherDecks.copies;
}

export default function FindDrawer() {
  const ed = useEditor();
  const { panel, setPanel, suggestFor, suggestShown, searchSeed, prefs, updatePrefs, commanders, identity, roles, counts, wishlist, collection, dismissed, say, userId } = ed;
  const entries = ed.state.entries;
  if (panel !== "search" && panel !== "suggest") return null;
  const { trees, suggestThemes, themeSettings, tags } = ed;
  // Themes that mark mostly the same deck cards count once in a suggestion's fit (themeGroups in score.ts).
  const suggestGroups = (() => {
    if (!trees || !suggestThemes.length) return undefined;
    const lineKeys = [...commanders, ...ed.mainLines]
      .filter((l) => !isLand(l.card.type_line))
      .map((l) => ({
        id: l.card.oracle_id,
        keys: new Set(cardKeys({ oracle: tags.oracleTags[l.card.oracle_id] ?? [], art: [], commander: false, land: false }, themeSettings.specific, trees)),
      }));
    return themeGroups(suggestThemes, (key) => new Set(lineKeys.filter((l) => l.keys.has(key)).map((l) => l.id)));
  })();
  const wish = userId ? { has: wishlist.has, toggle: async (id: string) => say(await wishlist.toggle(id)) } : undefined;
  return (
    <div id="suggest-panel" className="drawer scroll-mt-4">
      <FindCards
        tab={panel}
        onTab={(t) => (t === "search" ? ed.openSearch() : suggestFor && suggestShown ? setPanel("suggest") : ed.suggestOverall())}
        onClose={() => setPanel(null)}
      >
        <div hidden={panel !== "search"}>
          <CardSearch
            priceSource={ed.priceSource}
            // A new "See all results" while Search is already open starts it over with that text.
            key={searchSeed?.n ?? 0}
            entries={entries}
            identity={identity}
            commanderName={commanders.length === 1 ? commanders[0].card.name : commanders.length ? "your commanders" : null}
            onAdd={ed.addWithNotice}
            onPreview={ed.setPreview}
            onOpen={(list, index) => ed.setFound({ list, index, from: "search" })}
            hideInDeck={prefs.searchHideInDeck === true}
            onHideInDeck={(hide) => updatePrefs({ searchHideInDeck: hide })}
            withBanned={prefs.allowBanned === true}
            onWithBanned={(on) => updatePrefs({ allowBanned: on })}
            initialText={searchSeed?.text}
            initialLabel={searchSeed?.label}
            wording={ed.commanderWording.phrases}
            dismissed={{ has: (id) => dismissed.dismissed.has(id), toggle: (card) => ed.toggleDismissed(card) }}
            wish={wish}
            ownedOf={collection.tracking ? (id) => ownedCopies(collection.owned, id) : undefined}
            loadInOtherDecks={userId ? () => loadInOtherDecks(userId, ed.deck.id) : undefined}
          />
        </div>
        {suggestFor && suggestShown && (
          <div hidden={panel !== "suggest"}>
            <SuggestPanel
              priceSource={ed.priceSource}
              source={suggestFor}
              identity={identity ? [...identity] : ["W", "U", "B", "R", "G"]}
              deckIds={[...new Set(Object.keys(entries).map((k) => k.split("|")[1]))]}
              isInDeck={(id) => Object.keys(entries).some((k) => k.endsWith(`|${id}`))}
              hasCommander={commanders.length > 0}
              roleNames={Object.fromEntries(roles.map((r) => [r.key, r.name]))}
              score={{
                themes: ed.suggestThemes,
                keysOf: (c: PoolCard) => ed.keysOfTags(c.tags),
                rolesOf: (c: PoolCard) => ed.visibleRoleKeys(c, c.tags),
                under: new Set(roles.filter((r) => !r.land && (counts[r.key] ?? 0) < r.target).map((r) => r.key)),
                settings: ed.suggestStyle.settings,
                groups: suggestGroups,
              }}
              onSettings={ed.suggestStyle.setSettings}
              saveError={ed.suggestStyle.saveError ?? dismissed.saveError}
              dismissed={dismissed.dismissed}
              onDismiss={(card) => ed.toggleDismissed(card)}
              onRestore={dismissed.restore}
              bracket={{ target: ed.bracket.target, deck: ed.bracketDeck, deckIds: ed.deckCardIds }}
              owned={ed.ownedIds}
              onAdd={ed.addWithNotice}
              onPreview={ed.setPreview}
              onOpen={(list, index) => ed.setFound({ list, index, from: "suggest" })}
              onOverall={suggestFor && !(suggestFor.staples && !suggestFor.roleKey && !suggestFor.lands) ? ed.suggestOverall : undefined}
              onSearch={ed.openSearch}
              wish={wish}
            />
          </div>
        )}
      </FindCards>
    </div>
  );
}
