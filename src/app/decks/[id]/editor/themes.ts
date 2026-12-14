"use client";

// What the deck is about (refactor M5a): its top tags, the themes Suggest and the Smart Cutter score against,
// the archetype guess and the Plays line, and the one-time "What's this deck about?" and welcome tour prompts.
import { useEffect, useMemo, useRef, useState } from "react";
import { isLand } from "@/core/tags/roles";
import { aKey, cardKeys, deckKeyCounts, splitKey, themeTags, type ThemeCard, type ThemeTag } from "@/core/tags/themes";
import { applyOrder, readOrder } from "@/core/tags/order";
import type { CutterCard, DetectedArchetype } from "@/core/cutter/archetype";
import { GENERAL_KEY } from "@/core/cutter/archetype-key";
import { PLAYS_ASK_MAX_CARDS, isAutomatic, steerThemes, type Plays } from "@/core/tags/plays";
import { useArtTree } from "@/lib/tags/use-art-tree";
import { shouldShowTour } from "@/lib/tour/steps";
import { useCommanderWording } from "@/lib/deck/use-commander-wording";
import type { PlaysHeadline } from "../plays-line";
import type { DeckStore } from "./store";
import type { EditorUi } from "./ui";
import type { EditorSettings } from "./settings";
import type { EditorData } from "./data";
import type { EditorProps } from "./types";

type ArchetypeModules = Pick<typeof import("@/core/cutter/archetype"), "detectArchetypes" | "archetypeLabel"> &
  Pick<typeof import("@/core/cutter/archetypes"), "ARCHETYPES">;
let archetypeModules: Promise<ArchetypeModules> | null = null;
function loadArchetypes() {
  archetypeModules ??= Promise.all([import("@/core/cutter/archetype"), import("@/core/cutter/archetypes")]).then(([a, b]) => ({
    detectArchetypes: a.detectArchetypes,
    archetypeLabel: a.archetypeLabel,
    ARCHETYPES: b.ARCHETYPES,
  }));
  return archetypeModules;
}

export function useEditorThemes(props: EditorProps, store: DeckStore, ui: EditorUi, set: EditorSettings, data: EditorData) {
  const { deck, userId, readOnly, guest = false } = props;
  const { tags, roles, commanders, mainLines, hasCommander, size, lineRoleKeys } = data;
  const { themeSettings, hidden, prefs } = ui;
  const { plays, ownerOnly, cutter, cutterSettings } = set;
  const { say } = store;

  // ---------- top tags (Phase 3d) ----------
  const themeCards: ThemeCard[] = [...commanders, ...mainLines].map((l) => ({
    oracle: tags.oracleTags[l.card.oracle_id] ?? [],
    art: (tags.artTags[l.card.oracle_id] ?? []).map(([s]) => s),
    commander: l.board === "commander",
    land: isLand(l.card.type_line),
  }));
  const artTree = useArtTree(
    themeCards.flatMap((c) => c.art),
    tags.tree?.artN,
    themeSettings.mode === "flavor",
  );
  const trees = tags.tree ? { oracle: tags.tree, art: artTree } : null;
  const roleTagSet = new Set(roles.flatMap((r) => (r.tagSet ? [...r.tagSet] : [])));
  const themes: ThemeTag[] = trees ? themeTags(themeCards, { settings: themeSettings, trees, roleTags: roleTagSet, hidden }) : [];
  const commanderWording = useCommanderWording(commanders.map((l) => l.card));

  // "What's this deck about?" (v2, Nov 25, 2026): right after a new deck gets its commander, offer the Plays editor
  // with the commander's likely tags ticked, so Suggest and the Cutter are steered from the start. Asked once per deck
  // on this device; a deck that already has cards or picked Plays isn't asked.
  const playsAskKey = `plays-asked:${deck.id}`;
  const [playsAsked, setPlaysAsked] = useState<boolean | null>(null);
  useEffect(() => {
    let asked = false;
    try {
      asked = localStorage.getItem(playsAskKey) === "1";
    } catch {}
    setPlaysAsked(asked);
  }, [playsAskKey]);
  const markPlaysAsked = () => {
    setPlaysAsked(true);
    try {
      localStorage.setItem(playsAskKey, "1");
    } catch {}
  };
  const commanderTagsLoaded = commanders.length > 0 && commanders.every((c) => tags.loaded.has(c.card.oracle_id));
  const wantsPlays =
    playsAsked === false && !ownerOnly && !guest && !!userId && hasCommander && isAutomatic(plays) && size - commanders.length < PLAYS_ASK_MAX_CARDS;
  const { editingPlays, setEditingPlays, setPlaysIntro } = ui;
  useEffect(() => {
    if (!wantsPlays || editingPlays || !trees || !commanderTagsLoaded) return;
    markPlaysAsked();
    // A commander with no gameplay tags has nothing to pick from.
    if (!themes.length) return;
    setPlaysIntro(true);
    setEditingPlays(true);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [wantsPlays, editingPlays, !!trees, commanderTagsLoaded, themes.length]);

  // The welcome tour waits until the "What's this deck about?" step is done.
  const tourOffered = useRef(false);
  const { setTouring } = ui;
  useEffect(() => {
    if (tourOffered.current || !userId || !hasCommander || wantsPlays || editingPlays || !shouldShowTour(prefs, readOnly)) return;
    tourOffered.current = true;
    setTouring(true);
  }, [userId, hasCommander, prefs, readOnly, wantsPlays, editingPlays, setTouring]);

  // ---------- suggestions (Phase 4) ----------
  // Scored against the deck's top 15 GAMEPLAY themes (pool cards have oracle tags only), Specific or Broad as set.
  // Only standard role tags are left out: a custom role is made from a theme (Lifegain, Pridemate), and dropping its
  // tags left a life gain deck scored on +1/+1 counters alone (David, Nov 8, 2026: Cosmogrand Zenith, Herald of War).
  const suggestRoleTags = new Set(roles.flatMap((r) => (r.tagSet && !r.custom ? [...r.tagSet] : [])));
  // Tags picked in the Plays line always count, at double weight (steerThemes). Only oracle tags: the pool has no art tags.
  const playsOracle = plays.tags.filter((k) => k.startsWith("o:"));
  const steeredThemes = (cards: ThemeCard[], roleTags: Set<string>): ThemeTag[] => {
    if (!trees) return [];
    const opts = { settings: { ...themeSettings, mode: "gameplay" as const, sortBy: "relevance" as const }, trees, roleTags, hidden };
    const top = themeTags(cards, opts).slice(0, 15);
    return playsOracle.length ? steerThemes(top, themeTags(cards, { ...opts, limit: Infinity }), playsOracle) : top;
  };
  const suggestThemes: ThemeTag[] = steeredThemes(themeCards, suggestRoleTags);
  /** A pool card's theme keys, as the deck's own cards are read. */
  const keysOfTags = (oracle: string[]) => (trees ? cardKeys({ oracle, art: [], commander: false, land: false }, themeSettings.specific, trees) : []);

  // ---------- archetype and the Plays line ----------
  const cutterCards = (): CutterCard[] =>
    [...commanders, ...mainLines].map((l) => ({
      card: l.card,
      quantity: l.quantity,
      commander: l.board === "commander",
      tags: tags.oracleTags[l.card.oracle_id] ?? [],
      roles: lineRoleKeys(l),
    }));
  // The Plays line's archetype (v2): what the builder set (Plays or the Cutter's Yes / pick), else a guess from
  // the cards. Detection is the Cutter's own, a few ms, so it only reruns when the deck or its tags change.
  // Detection and the archetype list (about 30 KB) load after the page, so the first paint doesn't wait for them.
  const [arch, setArch] = useState<ArchetypeModules | null>(null);
  useEffect(() => {
    let on = true;
    void loadArchetypes().then((m) => on && setArch(m));
    return () => {
      on = false;
    };
  }, []);
  const allArchetypes = useMemo(() => (arch ? [...arch.ARCHETYPES, ...cutterSettings.prefs.archetypes] : []), [arch, cutterSettings.prefs.archetypes]);
  // The line lists are rebuilt each render, so the memo keys on what detection reads: cards, copies, roles.
  const archetypeInput = [...commanders, ...mainLines].map((l) => `${l.board[0]}${l.card.oracle_id}:${l.quantity}:${lineRoleKeys(l).join(",")}`).join("|");
  const ranked: DetectedArchetype[] = useMemo(
    () => (tags.tree && arch ? arch.detectArchetypes({ cards: cutterCards(), tree: tags.tree, combos: set.combos.combos.length, archetypes: allArchetypes }) : []),
    // eslint-disable-next-line react-hooks/exhaustive-deps -- cutterCards reads exactly what archetypeInput spells out
    [archetypeInput, tags.oracleTags, tags.tree, set.combos.combos.length, allArchetypes, arch],
  );
  const cutterArchetype = cutter.state.archetype;
  const settledArchetype = plays.archetype ?? (cutterArchetype.status !== "auto" ? cutterArchetype.key : null);
  /** The archetype the deck plays: the one set, else the best guess unless that is General. */
  const archetypePick = (() => {
    const set = settledArchetype ? ranked.find((d) => d.archetype.key === settledArchetype) : undefined;
    if (set) return { detected: set, picked: true };
    const guess = ranked[0];
    return guess && guess.archetype.key !== GENERAL_KEY ? { detected: guess, picked: false } : null;
  })();
  const playsHeadline: PlaysHeadline | null = archetypePick && arch ? { label: arch.archetypeLabel(archetypePick.detected), guessed: !archetypePick.picked } : null;
  // Answering Yes or picking an archetype in the Smart Cutter updates the Plays line too, so the two always agree.
  const lastCutterArchetype = useRef(cutterArchetype);
  useEffect(() => {
    const before = lastCutterArchetype.current;
    lastCutterArchetype.current = cutterArchetype;
    if (ownerOnly || (before.key === cutterArchetype.key && before.status === cutterArchetype.status)) return;
    const key = cutterArchetype.status === "auto" ? null : cutterArchetype.key;
    if (key !== plays.archetype) void set.savePlays({ ...plays, archetype: key });
    // eslint-disable-next-line react-hooks/exhaustive-deps -- only a change to the Cutter's answer should save
  }, [cutterArchetype]);
  /** Saving the Plays editor: an archetype set there becomes the Cutter's picked one (or back to its own guess). */
  const savePlaysFromEditor = (next: Plays) => {
    void set.savePlays(next);
    if (next.archetype !== settledArchetype) {
      cutter.setState((st) => ({
        ...st,
        archetype: next.archetype ? { key: next.archetype, status: "picked", rejected: st.archetype.rejected } : { key: null, status: "auto", rejected: st.archetype.rejected },
      }));
    }
    setEditingPlays(false);
    say("Saved what this deck plays.");
  };
  const tagLabel = (key: string) => {
    const { kind, slug } = splitKey(key);
    return kind === "o" ? (tags.tree?.label(slug) ?? slug) : (artTree?.label(slug) ?? Object.values(tags.artTags).flat().find(([s]) => aKey(s) === key)?.[1] ?? slug);
  };

  const keyCounts = deckKeyCounts(themeCards);
  const hiddenList = [...hidden].map((key) => ({ key, label: tagLabel(key) }));
  // Your own order for the left column (v2), saved in tag_view and used in every deck. Only the left column
  // follows it; the hero, suggestions and grouping keep their usual order.
  const roleOrder = readOrder(prefs.roleOrder);
  const tagOrder = readOrder(prefs.tagOrder);
  const shownRoles = applyOrder(roles, (r) => r.key, roleOrder);
  const shownThemes = applyOrder(themes, (t) => t.key, tagOrder);

  return {
    themeCards,
    artTree,
    trees,
    roleTagSet,
    themes,
    commanderWording,
    steeredThemes,
    suggestThemes,
    keysOfTags,
    cutterCards,
    ranked,
    archetypePick,
    playsHeadline,
    savePlaysFromEditor,
    tagLabel,
    keyCounts,
    hiddenList,
    roleOrder,
    tagOrder,
    shownRoles,
    shownThemes,
  };
}

export type EditorThemes = ReturnType<typeof useEditorThemes>;
