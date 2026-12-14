"use client";

// What the editor's buttons do (refactor M5a): adding cards, opening Suggest and Search, the below-target warning,
// Smart Cutter Apply, imports and land bases, locks, saving default targets and copying the deck.
import {
  entryKey,
  parseKey,
  planAdd,
  planBulk,
  planMove,
  planSetQuantity,
  planTagCards,
  BOARD_LABELS,
  type Board,
  type CardSummary,
  type Change,
  type DeckLine,
  type Plan,
} from "@/core/deck/model";
import { isBasicLand, BASIC_NAMES, landBaseChange, type LandBasePlan } from "@/core/deck/land-base";
import { pipsOf, type Color } from "@/core/deck/stats";
import { isLand } from "@/core/tags/roles";
import { withoutBracketTargets } from "@/core/tags/role-settings";
import type { MyTag } from "@/core/tags/my-tags";
import type { ThemeTag } from "@/core/tags/themes";
import type { ChosenPrinting } from "@/core/deck/printing";
import { planUseOwnedPrintings } from "@/core/deck/owned-printing";
import { belowTargetText, belowTargetWarning } from "@/core/cutter/below-target";
import { browserApi } from "@/api/browser";
import type { SuggestSource } from "../suggest-panel";
import type { AddItem, CutItem } from "../cutter-parts";
import type { PackageSource } from "../packages-panel";
import { copyDeck } from "../../actions";
import type { DeckStore } from "./store";
import type { EditorUi } from "./ui";
import type { EditorSettings } from "./settings";
import type { EditorData } from "./data";
import type { EditorThemes } from "./themes";
import type { EditorProps } from "./types";

const scrollToDrawer = () => requestAnimationFrame(() => document.getElementById("suggest-panel")?.scrollIntoView({ behavior: "smooth", block: "start" }));

export function useEditorActions(props: EditorProps, store: DeckStore, ui: EditorUi, set: EditorSettings, data: EditorData, th: EditorThemes) {
  const { deck, userId, readOnly } = props;
  const { run, commit, prepare, say, flash } = store;
  const { entries, cards, tagCards } = store.state;
  const { roles, counts, tags, commanders, mainLines } = data;
  const { ownerOnly } = set;

  const toggleMyTag = (t: MyTag, onCards: CardSummary[], on: boolean) => run(planTagCards(tagCards, t.id, t.name, onCards, on));
  const toggleLock = (card: CardSummary, on: boolean) => {
    set.cutter.setState((st) => ({ ...st, locks: on ? [...new Set([...st.locks, card.oracle_id])] : st.locks.filter((x) => x !== card.oracle_id) }));
    say(on ? `${card.name} is locked: the Smart Cutter will never suggest cutting it.` : `${card.name} is unlocked.`);
  };
  const openLine = (l: DeckLine) => ui.setSheet({ oracle_id: l.card.oracle_id, board: l.board });

  /** Asks first when a manual removal would put a role below target (David, Nov 7, 2026); otherwise just does it. */
  const guardRemoval = (plan: Plan, proceed: () => void) => {
    if (ownerOnly || !plan.ok || !set.cutterSettings.prefs.belowTargetWarning) return proceed();
    const net: Record<string, number> = {};
    for (const r of plan.change.rows) if (r.board === "main" || r.board === "commander") net[r.oracle_id] = (net[r.oracle_id] ?? 0) + r.from - r.to;
    const removing = Object.fromEntries(Object.entries(net).filter(([, n]) => n > 0));
    const rows = Object.keys(removing).length ? belowTargetWarning(th.cutterCards(), roles, removing) : [];
    if (!rows.length) return proceed();
    ui.setBelowTarget({ lines: belowTargetText(rows), proceed });
  };

  /** Smart Cutter Apply: every cut and swap as one edit, with a reason per card for the Timeline. */
  const applyCuts = (cuts: CutItem[], adds: AddItem[], toMaybe: boolean): boolean => {
    type Item = { cut: true; c: CutItem } | { cut: false; a: AddItem };
    const items: Item[] = [...cuts.map((c) => ({ cut: true as const, c })), ...adds.map((a) => ({ cut: false as const, a }))];
    const n = cuts.reduce((x, c) => x + c.quantity, 0);
    const label = `Smart Cutter: cut ${n === 1 ? "1 card" : `${n} cards`}${adds.length ? `, added ${adds.length}` : ""}${toMaybe ? " (to the maybeboard)" : ""}`;
    const { plan, skipped } = planBulk(
      entries,
      items,
      (e, it) => {
        if (!it.cut) return planAdd(e, it.a.card, "main");
        if (toMaybe) return planMove(e, it.c.card, "main", "maybe");
        return planSetQuantity(e, it.c.card, "main", Math.max(0, (e[entryKey("main", it.c.card.oracle_id)] ?? 0) - it.c.quantity));
      },
      () => label,
    );
    if (!plan.ok) {
      say(plan.reason);
      return false;
    }
    const notes = Object.fromEntries([...cuts.map((c) => [c.card.oracle_id, c.reason]), ...adds.map((a) => [a.card.oracle_id, a.reason])]);
    commit(prepare({ ...plan.change, notes: { label: "Smart Cutter", cards: notes } }, false), adds.map((a) => a.card));
    say(`${label}.${skipped.length ? ` Skipped ${skipped.length}: ${skipped[0]}` : ""} Ctrl+Z undoes it.`, true);
    return true;
  };

  /** More › Use printings I own (Dec 6, 2026): every card you own switches to a printing from your collection, one Ctrl+Z. */
  const switchToOwned = () => {
    if (!set.collection.loaded) return say("Your collection is still loading. Try again in a moment.");
    const plan = planUseOwnedPrintings(data.deckLines, store.state.printings, set.splits, cards, set.collection.owned);
    if (!plan.ok) return say(plan.reason);
    commit(prepare(plan.change, false));
    ui.setPanel(null);
    say(`${plan.change.label}. Ctrl+Z undoes it.`, true);
  };

  /** A whole import is one change: one save call, one undo step. */
  const applyImport = (plain: Change, newCards: CardSummary[]) => {
    const change = prepare(plain);
    commit(change, newCards);
    ui.setPanel(null);
    say(`${change.label}. Ctrl+Z undoes the whole import.`);
  };
  /** Auto build land base (v2): one Change, so one Ctrl+Z takes every added land back. */
  const applyLandBase = (plan: LandBasePlan, basicCards: Record<string, CardSummary>, newCards: CardSummary[]) => {
    const change = prepare(landBaseChange(entries, plan, basicCards));
    if (change.rows.length === 0) return;
    commit(change, newCards);
    ui.setPanel(null);
    say(`${change.label}. Ctrl+Z takes them all back.`, true);
  };

  const openSuggest = (source: SuggestSource) => {
    ui.setSuggestFor(source);
    ui.setSuggestShown(true);
    ui.setPanel("suggest");
    scrollToDrawer();
  };
  const suggestForRole = (key: string) => {
    const r = roles.find((x) => x.key === key);
    if (!r) return;
    openSuggest({ label: r.name, slugs: r.tagSet ? [...r.tagSet] : [], lands: !!r.land, roleKey: r.key });
  };
  /** The Search tab, with a query to run (and what it is in words), or as it was. */
  const openSearch = (text?: string, label?: string) => {
    if (text !== undefined) ui.setSearchSeed((s) => ({ text, label, n: (s?.n ?? 0) + 1 }));
    ui.setPanel("search");
    scrollToDrawer();
  };
  const suggestForTag = (t: ThemeTag) => {
    if (!tags.tree || t.kind !== "o") return;
    openSuggest({ label: t.label, slugs: [...tags.tree.descendants([t.slug])] });
  };
  const suggestOverall = () => {
    if (!tags.tree) return;
    if (!th.suggestThemes.length) return say("Add a few more cards first: overall suggestions follow the deck's shared themes.");
    // Specific mode scores exact tags only, so ask for exactly those; Broad also matches every sub-tag. (Sub-tags of
    // broad themes like "triggered ability" made the pool huge and slow without changing the scores.)
    const slugs = th.suggestThemes.map((t) => t.slug);
    // Staples come from the roles the deck is short on (lands aside: they have their own 💡).
    const short = roles.filter((r) => !r.land && r.tagSet && (counts[r.key] ?? 0) < r.target);
    const landsRole = roles.find((r) => r.land);
    openSuggest({
      label: "this deck",
      slugs: ui.themeSettings.specific ? slugs : [...tags.tree.descendants(slugs)],
      staples: short.flatMap((r) => [...r.tagSet!]),
      // Under the Lands target, lands join the suggestions (v2); a hidden Lands role asks for none.
      landsShort: Math.max(0, landsRole ? landsRole.target - (counts[landsRole.key] ?? 0) : 0) || undefined,
      // Wording matches (v2): the commander's wording and what feeds it, once its text has loaded.
      wording: th.commanderWording.plan?.phrases.length ? th.commanderWording.plan : undefined,
    });
  };

  /** Not for this deck, from Suggested, Search or the card sheet: hides the card from both tabs for this deck, or brings it back. */
  const toggleDismissed = (card: CardSummary) => {
    if (set.dismissed.dismissed.has(card.oracle_id)) {
      set.dismissed.restore(card.oracle_id);
      say(`${card.name} is back in this deck's suggestions and searches.`);
    } else {
      set.dismissed.dismiss(card.oracle_id);
      say(`${card.name} is hidden from this deck's suggestions and searches. The note at the top of the list brings it back.`);
    }
  };

  /** Adds a card found outside the deck list (search results, drag from Scryfall) and confirms it. */
  const addWithNotice = (card: CardSummary, board: Board, printing?: ChosenPrinting) => {
    const plan = planAdd(entries, card, board);
    // A dragged printing applies when this adds the row; extra copies of a card already here share its printing.
    const pinned =
      plan.ok && printing && !entries[entryKey(board, card.oracle_id)]
        ? { ...plan, change: { ...plan.change, printings: [{ oracle_id: card.oracle_id, board, from: null, to: printing }] } }
        : plan;
    if (run(pinned, card)) {
      flash(card.oracle_id);
      say(`Added ${card.name} to the ${BOARD_LABELS[board].toLowerCase()}.`, true);
    }
  };

  const landRole = data.allRoles.find((r) => r.land);
  const landRoleKey = landRole?.key ?? "lands";
  const landTarget = landRole?.target ?? 37;
  /** What Auto build land base needs from the deck: nonbasic lands, basics by color, and spell pips. */
  const landStats = () => {
    const basicCounts: Partial<Record<Color | "C", number>> = {};
    const pips: Partial<Record<Color, number>> = {};
    let nonbasicCount = 0;
    for (const l of [...commanders, ...mainLines]) {
      if (isLand(l.card.type_line)) {
        const color = (Object.keys(BASIC_NAMES) as (Color | "C")[]).find((c) => BASIC_NAMES[c] === l.card.name);
        if (isBasicLand(l.card) && color) basicCounts[color] = (basicCounts[color] ?? 0) + l.quantity;
        else if (!isBasicLand(l.card)) nonbasicCount += l.quantity;
      } else {
        for (const [c, n] of Object.entries(pipsOf(l.card.mana_cost)) as [Color, number][]) pips[c] = (pips[c] ?? 0) + n * l.quantity;
      }
    }
    return { basicCounts, pips, nonbasicCount };
  };

  const saveDefaults = async () => {
    if (!userId) return "Sign in to save defaults.";
    // Tutors stays out: each deck follows its own bracket for it.
    const targets = withoutBracketTargets(set.roleSettings.targets);
    const { error } = await browserApi().profiles.update(userId, { default_role_targets: targets, custom_roles: set.roleSettings.custom });
    if (error) return `Couldn't save: ${error.message}`;
    set.setDefaults({ targets, custom: set.roleSettings.custom });
    return "Saved. New decks will start with these targets.";
  };

  /** Packages (V3): the groups of this deck's cards that can be saved as a package. */
  const packageSources = (selectedLines: DeckLine[]): PackageSource[] => {
    const lines: DeckLine[] = Object.entries(entries).flatMap(([k, quantity]) => {
      const { board, oracle_id } = parseKey(k);
      return quantity > 0 && cards[oracle_id] ? [{ board, quantity, card: cards[oracle_id] }] : [];
    });
    const main = lines.filter((l) => l.board === "main");
    const out: PackageSource[] = [];
    if (selectedLines.length) out.push({ key: "selected", label: "The cards you picked", lines: selectedLines });
    for (const r of roles) {
      const inRole = main.filter((l) => data.lineRoleKeys(l).includes(r.key));
      if (inRole.length) out.push({ key: `role:${r.key}`, label: `Cards in ${r.name}`, lines: inRole });
    }
    for (const t of set.myTags.tags) {
      const tagged = main.filter((l) => (tagCards[l.card.oracle_id] ?? []).includes(t.id));
      if (tagged.length) out.push({ key: `tag:${t.id}`, label: `Cards with your tag ${t.name}`, lines: tagged });
    }
    if (main.length) out.push({ key: "main", label: "The whole mainboard", lines: main });
    const maybe = lines.filter((l) => l.board === "maybe");
    if (maybe.length) out.push({ key: "maybe", label: "The maybeboard", lines: maybe });
    return out;
  };

  /** Copy to my decks (v2): the server makes the copy and opens it; a signed-out viewer goes to sign in first. */
  const copy = () => {
    if (ui.copying) return;
    if (!userId) {
      window.location.href = `/login?next=${encodeURIComponent(`/decks/${deck.id}`)}`;
      return;
    }
    if (!readOnly && store.status.state !== "saved") {
      say("Wait a moment: your last edits are still saving.");
      return;
    }
    ui.setCopying(true);
    copyDeck(deck.id).catch((e: unknown) => {
      // A redirect to the new deck also lands here in some Next versions; only real errors carry a message we show.
      if (e instanceof Error && !/NEXT_REDIRECT/.test(e.message)) say(e.message);
      ui.setCopying(false);
    });
  };

  return {
    toggleMyTag,
    toggleLock,
    openLine,
    guardRemoval,
    applyCuts,
    applyImport,
    applyLandBase,
    switchToOwned,
    openSuggest,
    suggestForRole,
    openSearch,
    suggestForTag,
    suggestOverall,
    toggleDismissed,
    addWithNotice,
    landRoleKey,
    landTarget,
    landStats,
    saveDefaults,
    packageSources,
    copy,
  };
}

export type EditorActions = ReturnType<typeof useEditorActions>;
