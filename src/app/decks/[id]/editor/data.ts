"use client";

// What the deck looks like on screen (refactor M5a): tags and roles, the lines on each board, the bracket check,
// each card's badges, the role counts and the sections the deck view draws. Worked out on every redraw.
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { deckIdentity, deckSize, entryKey, linesFor, outsideIdentity, BOARD_LABELS, type Board, type CardSummary, type DeckLine } from "@/core/deck/model";
import { groupLines, sortLines } from "@/core/deck/grouping";
import { buildRoleDefs, hiddenRoleKeys, roleStatus, TUTORS_KEY } from "@/core/tags/role-settings";
import { isLand, resolveRoles, rolesOf } from "@/core/tags/roles";
import { printingIdFromImage } from "@/core/deck/printing";
import { assignSubgroups, landSubgroup, subgroupCandidates, subgroupTitle } from "@/core/tags/role-subgroups";
import { myTagHighlight, tagsOfCard } from "@/core/tags/my-tags";
import { estimateBracket, overTarget } from "@/core/brackets/evaluate";
import { BRACKET_RULES } from "@/core/brackets/rules";
import { applyManaValues } from "@/core/deck/mana-values";
import { ownedMatch } from "@/core/deck/collection";
import { shownParts } from "@/core/deck/collection-targets";
import { readCardLang } from "@/core/deck/card-language";
import { artCount } from "@/core/deck/splits";
import { prettyTag, roleColor } from "@/core/tags/pretty";
import { useTagData } from "@/lib/tags/use-tag-data";
import { useChosenArtTags } from "@/lib/tags/use-chosen-art-tags";
import { useLocalized } from "@/lib/deck/use-localized";
import type { GenomeGroup } from "@/components/genome-strip";
import { cardFlag } from "../bracket-badge";
import type { DeckItem, ViewSection } from "../deck-views";
import type { DeckStore } from "./store";
import type { EditorUi } from "./ui";
import type { EditorSettings } from "./settings";
import type { EditorProps } from "./types";

export function useEditorData(props: EditorProps, store: DeckStore, ui: EditorUi, set: EditorSettings) {
  const { entries, cards, categories, tagCards } = store.state;
  const { highlight, preview, found, view, selecting, selected } = ui;

  // ---------- tags and roles ----------
  // Tags for every card we know about, plus whatever is being previewed (a search result, say).
  const tagIds = useMemo(
    () => [...new Set([...Object.keys(cards), ...(preview ? [preview.oracle_id] : []), ...(found ? [found.list[found.index].oracle_id] : [])])],
    [cards, preview, found],
  );
  const tags = useChosenArtTags(useTagData(tagIds, props.initialTags), set.shownPrintings);
  // Tutors follows the target bracket until its slider is moved (C1b).
  const roleDefs = useMemo(
    () => buildRoleDefs(set.roleSettings.targets, set.roleSettings.custom, set.bracket.target),
    [set.roleSettings.targets, set.roleSettings.custom, set.bracket.target],
  );
  const allRoles = useMemo(() => (tags.tree ? resolveRoles(roleDefs, tags.tree) : []), [tags.tree, roleDefs]);
  const hiddenRoles = useMemo(() => hiddenRoleKeys(set.roleSettings.targets), [set.roleSettings.targets]);
  const roles = useMemo(() => allRoles.filter((r) => !hiddenRoles.has(r.key)), [allRoles, hiddenRoles]);
  // Worked out against every role, then filtered: a card that is a board wipe stays out of Targeted removal
  // even while Board wipes is hidden.
  const visibleRoleKeys = useCallback(
    (card: Parameters<typeof rolesOf>[0], slugs: string[] | undefined) => rolesOf(card, slugs, allRoles).filter((k) => !hiddenRoles.has(k)),
    [allRoles, hiddenRoles],
  );
  // Remembered per card until the tags or roles change: the editor redraws on every hover, and each redraw asks for
  // every card's roles several times (bars, genome strip, highlight, badges, archetype). rolesOf reads only the card's
  // type line and land flag, which are the same for every printing, so the oracle id is a safe key.
  // Callers must not change the returned array, since it is shared.
  const roleKeysOf = useMemo(() => {
    const known = new Map<string, string[]>();
    return (card: CardSummary) => {
      let keys = known.get(card.oracle_id);
      if (!keys) {
        keys = visibleRoleKeys(card, tags.oracleTags[card.oracle_id]);
        known.set(card.oracle_id, keys);
      }
      return keys;
    };
  }, [tags.oracleTags, visibleRoleKeys]);
  /** Roles a deck row counts toward: its manual category when set (step 3f), otherwise its tags. */
  const lineRoleKeys = (l: DeckLine) => {
    const c = categories[entryKey(l.board, l.card.oracle_id)];
    if (c === "none") return [];
    if (c && roles.some((r) => r.key === c)) return [c];
    return roleKeysOf(l.card);
  };
  const matchesHighlight = (line: DeckLine) => {
    const card = line.card;
    if (!highlight) return false;
    if (highlight.startsWith("role:")) return lineRoleKeys(line).includes(highlight.slice(5));
    if (highlight.startsWith("my:")) return (tagCards[card.oracle_id] ?? []).includes(highlight.slice(3));
    if (highlight.startsWith("art:")) return (tags.artTags[card.oracle_id] ?? []).some(([s]) => `art:${s}` === highlight);
    return (tags.oracleTags[card.oracle_id] ?? []).includes(highlight);
  };
  const highlightLabel = highlight
    ? highlight.startsWith("role:")
      ? (roles.find((r) => `role:${r.key}` === highlight)?.name ?? highlight.slice(5))
      : highlight.startsWith("my:")
        ? (set.myTags.tags.find((t) => myTagHighlight(t.id) === highlight)?.name ?? "a deleted tag")
        : highlight.startsWith("art:")
          ? (Object.values(tags.artTags).flat().find(([s]) => `art:${s}` === highlight)?.[1] ?? highlight.slice(4))
          : prettyTag(tags.tree?.label(highlight) ?? highlight)
    : null;
  const showMyTags = ui.prefs.showMyTags !== false;
  const myTagsOfCard = (oracleId: string) => tagsOfCard(tagCards, oracleId, set.myTags.tags);

  // ---------- what's on screen ----------
  const identity = deckIdentity(entries, cards);
  const size = deckSize(entries);
  const countedCards = useMemo(() => applyManaValues(set.pricedCards, set.manaValues), [set.pricedCards, set.manaValues]);
  const rawLines = (["commander", "companion", "main", "maybe"] as Board[]).map((b) => linesFor(entries, countedCards, b, set.pricedPrintings));
  // Card language (v2): pictures in your language where that printing exists in it.
  // Your setting, also on decks shared with you and precons (prefs are the viewer's own).
  const cardLang = readCardLang(ui.prefs);
  const localize = useLocalized(cardLang, rawLines.flat().map((l) => printingIdFromImage(l.card.image_normal)));
  const [commanders, companions, mainLines, maybeLines] = rawLines.map((ls) => (cardLang === "en" ? ls : ls.map((l) => ({ ...l, card: localize(l.card) }))));
  const hasCommander = commanders.length > 0;
  const deckLines = [...commanders, ...companions, ...mainLines];

  // Bracket estimate and the cards that go above the target (they get a ⚠ badge like other warnings).
  // The deck as the bracket check sees it (also used to screen suggestions, 5c).
  const bracketDeck = {
    lines: deckLines,
    tagsOf: (id: string) => tags.oracleTags[id] ?? [],
    massLandDenialTags: tags.tree ? tags.tree.descendants(BRACKET_RULES.tags.massLandDenial) : new Set<string>(),
    extraTurnTags: tags.tree ? tags.tree.descendants(BRACKET_RULES.tags.extraTurn) : new Set<string>(),
  };
  const estimate = tags.tree ? estimateBracket({ ...bracketDeck, combos: set.combos.combos }) : null;
  const bracketFlags = new Map<string, string[]>();
  for (const f of estimate ? overTarget(estimate, set.bracket.target) : [])
    for (const id of f.cards) bracketFlags.set(id, [...(bracketFlags.get(id) ?? []), cardFlag(f, id, (x) => cards[x]?.name ?? "another card")]);

  const warningsFor = (line: DeckLine) => {
    const w: string[] = [];
    if (line.board !== "maybe")
      for (const flag of bracketFlags.get(line.card.oracle_id) ?? []) w.push(`Above bracket ${set.bracket.target}: ${flag}`);
    if (!line.card.commander_legal)
      w.push(
        line.card.commander_status === "banned"
          ? "Banned in Commander"
          : line.card.commander_status === "preview"
            ? "Not released yet (legal from its release day)"
            : "Not legal in Commander",
      );
    if (outsideIdentity(line.card, identity)) w.push("Outside your commander's colors");
    if (line.board === "commander" && !line.card.can_be_commander) w.push("Can't normally be a commander");
    return w;
  };
  const { collection, splits, cardNotes } = set;
  const decorate = (line: DeckLine): DeckItem => {
    const id = line.card.oracle_id;
    const key = entryKey(line.board, id);
    const roleKeys = lineRoleKeys(line);
    const arts = splits[key] ? artCount(line.quantity, line.printing, splits[key]) : 0;
    return {
      line,
      warnings: warningsFor(line),
      // Basic lands and most lands have no function tags; only flag spells.
      untagged: tags.loaded.has(id) && !tags.oracleTags[id]?.length && !isLand(line.card.type_line),
      flags: set.flags[id] ?? 0,
      tutor: roleKeys.includes(TUTORS_KEY),
      locked: line.board === "main" && set.locked.has(id),
      highlighted: matchesHighlight(line),
      fresh: store.fresh === id,
      // In Group by Role the heading already names the first role.
      roleNames: roleKeys.slice(view.group === "role" ? 1 : 0).map((k) => roles.find((r) => r.key === k)?.name ?? k),
      myTags: showMyTags ? myTagsOfCard(id) : [],
      manual: !!categories[key],
      selected: selecting ? selected.has(key) : undefined,
      owned: collection.tracking ? ownedMatch(collection.owned, id, shownParts(line, splits, cards[id])) : undefined,
      note: cardNotes.notes[id],
      arts: arts > 1 ? arts : undefined,
    };
  };
  // Role subgroups (step 3e): for each role, which subgroup each card that fills it goes in.
  const subgroupMaps = new Map<string, Map<string, string | null>>();
  if (tags.tree && view.group === "role") {
    for (const r of roles) {
      if (r.land || !r.tagSet) continue;
      const items = mainLines
        .filter((l) => lineRoleKeys(l).includes(r.key))
        .map((l) => ({ id: l.card.oracle_id, candidates: subgroupCandidates(tags.oracleTags[l.card.oracle_id] ?? [], r, tags.tree!) }));
      subgroupMaps.set(r.key, assignSubgroups(items));
    }
  }
  const roleContext = {
    rolesOf: lineRoleKeys,
    myTagsOf: (l: DeckLine) => myTagsOfCard(l.card.oracle_id).map((t) => ({ key: t.id, title: t.name, order: set.myTags.tags.indexOf(t) })),
    roleOrder: roles.map((r) => ({ key: r.key, name: r.name })),
    subgroupOf: (l: DeckLine, roleKey: string) => {
      if (roles.find((r) => r.key === roleKey)?.land) return landSubgroup(l.card);
      const slug = subgroupMaps.get(roleKey)?.get(l.card.oracle_id);
      return slug && tags.tree ? { key: slug, title: subgroupTitle(slug, tags.tree) } : null;
    },
  };
  // Role counts cover the 100-card deck: commander(s) plus mainboard. The genome strip in the banner (one stripe
  // per card under the first role it fills) is worked out in the same pass, so each card's roles are read once.
  const counts: Record<string, number> = {};
  const genomeGroups: GenomeGroup[] = (() => {
    const order = new Map(roles.map((r, i) => [r.key, i]));
    const byKey = new Map<string, number>();
    for (const l of [...commanders, ...mainLines]) {
      let first: string | null = null;
      let firstAt = Infinity;
      for (const k of lineRoleKeys(l)) {
        counts[k] = (counts[k] ?? 0) + l.quantity;
        const at = order.get(k);
        if (at !== undefined && at < firstAt) [first, firstAt] = [k, at];
      }
      const key = first ?? "other";
      byKey.set(key, (byKey.get(key) ?? 0) + l.quantity);
    }
    return [
      ...roles.map((r) => ({ key: r.key, label: r.name, color: roleColor(r.name), count: byKey.get(r.key) ?? 0 })),
      { key: "other", label: "No role", color: "color-mix(in srgb, var(--foreground) 22%, transparent)", count: byKey.get("other") ?? 0 },
    ];
  })();
  // How many cards in the deck (commander + mainboard) carry each My tag.
  const myTagCounts: Record<string, number> = {};
  for (const l of deckLines) for (const id of tagCards[l.card.oracle_id] ?? []) myTagCounts[id] = (myTagCounts[id] ?? 0) + l.quantity;
  const underTarget = roles.filter((r) => roleStatus(counts[r.key] ?? 0, r.target) === "under").length;
  const complete = size === 100 && roles.length > 0 && underTarget === 0;
  // Finishing the deck is the big moment. Only an edit in this visit counts, not opening a finished deck.
  const [celebrate, setCelebrate] = useState(false);
  const wasComplete = useRef(complete);
  const editCount = store.state.past.length;
  const { say } = store;
  useEffect(() => {
    if (complete && !wasComplete.current && editCount > 0) {
      setCelebrate(true);
      say("100 cards, every role covered. Deck complete!");
      window.setTimeout(() => setCelebrate(false), 1600);
    }
    wasComplete.current = complete;
  }, [complete, editCount, say]);

  const sections: ViewSection[] = [
    ...(commanders.length ? [{ key: "commander", title: BOARD_LABELS.commander, lines: sortLines(commanders, "name") }] : []),
    ...(companions.length ? [{ key: "companion", title: BOARD_LABELS.companion, lines: companions }] : []),
    ...groupLines(mainLines, view.group, view.sort, roleContext).map((s) => ({
      ...s,
      key: `main:${s.key}`,
      parent: s.parent ? { ...s.parent, key: `main:${s.parent.key}` } : undefined,
    })),
    ...(maybeLines.length ? [{ key: "maybe", title: BOARD_LABELS.maybe, lines: sortLines(maybeLines, view.sort) }] : []),
  ].map((s: { key: string; title: string; lines: DeckLine[]; parent?: ViewSection["parent"] }) => ({
    key: s.key,
    title: s.title,
    count: s.lines.reduce((n, l) => n + l.quantity, 0),
    items: s.lines.map(decorate),
    parent: s.parent,
  }));

  // The card sheet steps through cards in screen order.
  const order = sections.flatMap((s) => s.items.map((i) => i.line));
  // The deck image: a card's art, following its chosen printing. A card no longer in the deck falls back to the commander.
  const coverCard = set.coverId
    ? (["commander", "companion", "main", "maybe"] as Board[]).flatMap((b) => linesFor(entries, cards, b, set.shownPrintings)).find((l) => l.card.oracle_id === set.coverId)?.card
    : null;
  const { sheet, setSheet } = ui;
  const sheetIndex = sheet ? order.findIndex((l) => l.card.oracle_id === sheet.oracle_id && l.board === sheet.board) : -1;
  const sheetLine = sheetIndex >= 0 ? order[sheetIndex] : null;
  useEffect(() => {
    if (sheet && sheetIndex < 0) setSheet(null); // the card was removed
  }, [sheet, sheetIndex, setSheet]);
  // The card panel rests on the commander until a card is hovered.
  const shown = preview ?? commanders[0]?.card ?? null;
  const shownLine = shown ? deckLines.find((l) => l.card.oracle_id === shown.oracle_id) : undefined;

  return {
    tags,
    allRoles,
    hiddenRoles,
    roles,
    visibleRoleKeys,
    roleKeysOf,
    lineRoleKeys,
    matchesHighlight,
    highlightLabel,
    showMyTags,
    myTagsOfCard,
    identity,
    size,
    commanders,
    companions,
    mainLines,
    maybeLines,
    deckLines,
    hasCommander,
    bracketDeck,
    estimate,
    warningsFor,
    counts,
    genomeGroups,
    myTagCounts,
    complete,
    celebrate,
    sections,
    order,
    coverCard,
    sheetIndex,
    sheetLine,
    shown,
    shownLine,
  };
}

export type EditorData = ReturnType<typeof useEditorData>;
