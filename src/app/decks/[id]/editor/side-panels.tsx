"use client";

// The panels beside the deck (refactor M5a, movable since M5b): Roles, Top tags and My tags. Each reads the editor
// on its own, so the shared layout shell can put it left, right, above or below the cards, or the phones' fold.
import { customKey, roleNameFromLabel, roleTone, withoutBracketTargets, withRoleHidden } from "@/core/tags/role-settings";
import { landBaseAbout } from "@/core/deck/land-base-about";
import { myTagHighlight } from "@/core/tags/my-tags";
import { mergeOrder } from "@/core/tags/order";
import { splitKey, themeSettingsToSaved, treeCard } from "@/core/tags/themes";
import { prettyTag, roleColor } from "@/core/tags/pretty";
import { shownPanels } from "@/core/layout/panels";
import type { ShellPanel } from "@/components/panel-layout/types";
import { RoleCount, RoleProfile, RoleRail } from "../role-profile";
import { highlightValue, TopTags } from "../top-tags";
import { MyTagsPanel } from "../my-tags-ui";
import { PreviewBody } from "./preview-panel";
import { useEditor } from "./context";
import { FoldTab } from "./bits";

/** The role profile: bars, targets, custom and hidden roles, and their 💡 Suggest buttons. */
export function RolesPanel({ hideTitle = false }: { hideTitle?: boolean }) {
  const ed = useEditor();
  const { roleSettings, highlight, setHighlight, toggleHighlight, readOnly, updatePrefs, roleOrder, allRoles, hiddenRoles } = ed;
  return (
    <RoleProfile
      hideTitle={hideTitle}
      tree={ed.tags.tree}
      roles={ed.shownRoles}
      counts={ed.counts}
      editing={ed.editingTargets}
      onEditing={ed.setEditingTargets}
      onReorder={(keys) => updatePrefs({ roleOrder: mergeOrder(keys, roleOrder) })}
      onResetOrder={() => updatePrefs({ roleOrder: [], tagOrder: [] })}
      readOnly={ed.ownerOnly}
      highlight={highlight}
      saveError={roleSettings.saveError}
      onTarget={(key, n) => {
        if (key.startsWith("c:")) roleSettings.setCustom((cs) => cs.map((c) => (customKey(c.slug) === key ? { ...c, target: n } : c)));
        else roleSettings.setTargets((t) => ({ ...t, [key]: n }));
      }}
      onHighlight={(key) => toggleHighlight(`role:${key}`)}
      onSuggest={readOnly ? undefined : ed.suggestForRole}
      onAddCustom={(role) => roleSettings.setCustom((cs) => [...cs, role])}
      onRemoveCustom={(key) => {
        roleSettings.setCustom((cs) => cs.filter((c) => customKey(c.slug) !== key));
        if (highlight === `role:${key}`) setHighlight(null);
      }}
      onSaveDefaults={ed.saveDefaults}
      onBuildLands={readOnly ? undefined : () => ed.setPanel("lands")}
      buildLandsAbout={landBaseAbout(ed.landTarget)}
      hiddenRoles={allRoles.filter((r) => hiddenRoles.has(r.key)).map((r) => ({ key: r.key, name: r.name }))}
      onHideRole={(key, hide) => {
        roleSettings.setTargets((t) => withRoleHidden(t, key, hide));
        if (highlight === `role:${key}`) setHighlight(null);
      }}
      onResetDefaults={() => {
        roleSettings.setTargets(withoutBracketTargets(ed.defaults.targets));
        roleSettings.setCustom(ed.defaults.custom);
      }}
    />
  );
}

/** The deck's top tags (Phase 3d): switches, tree cards, hide, make a role, and 💡 Suggest. */
export function TopTagsPanel({ hideTitle = false }: { hideTitle?: boolean }) {
  const ed = useEditor();
  const { highlight, setHighlight, toggleHighlight, readOnly, updatePrefs, tagOrder, trees, themeSettings, tags } = ed;
  return (
    <TopTags
      hideTitle={hideTitle}
      editing={ed.editingTargets}
      onReorder={(keys) => updatePrefs({ tagOrder: mergeOrder(keys, tagOrder) })}
      themes={ed.shownThemes}
      settings={themeSettings}
      loading={!tags.tree || (themeSettings.mode === "flavor" && !ed.artTree && ed.themeCards.some((c) => c.art.length > 0))}
      readOnly={readOnly}
      highlight={highlight}
      hidden={ed.hiddenList}
      roleSlugs={new Set(ed.roleSettings.custom.map((c) => c.slug))}
      treeCardFor={(key) => (trees ? treeCard(key, trees, ed.keyCounts) : null)}
      onSettings={(t) => updatePrefs(themeSettingsToSaved(t))}
      onHighlight={(t) => toggleHighlight(highlightValue(t))}
      onToggleHidden={(key) => {
        ed.toggleHidden(key);
        if (highlight && highlightValue(splitKey(key)) === highlight) setHighlight(null);
      }}
      onSuggest={readOnly ? undefined : ed.suggestForTag}
      onMakeRole={(t) => {
        ed.roleSettings.setCustom((cs) => [...cs, { slug: t.slug, name: roleNameFromLabel(t.label), target: Math.max(1, t.count) }]);
        ed.say(`Added a "${roleNameFromLabel(t.label)}" role with a target of ${Math.max(1, t.count)}. Adjust it in the role profile.`);
      }}
    />
  );
}

/** Your own labels on cards (step 3f): counts, highlight, show on cards, rename and delete. */
export function MyTagsSection({ hideTitle = false }: { hideTitle?: boolean }) {
  const ed = useEditor();
  const { myTags, highlight, setHighlight, toggleHighlight, say, dispatch } = ed;
  return (
    <MyTagsPanel
      hideTitle={hideTitle}
      tags={myTags.tags}
      counts={ed.myTagCounts}
      highlight={highlight}
      show={ed.showMyTags}
      readOnly={ed.ownerOnly}
      loading={!myTags.loaded}
      onShow={(show) => ed.updatePrefs({ showMyTags: show })}
      onHighlight={(t) => toggleHighlight(myTagHighlight(t.id))}
      onUpdate={myTags.update}
      onDelete={async (t) => {
        const problem = await myTags.remove(t.id);
        if (!problem) {
          dispatch({ type: "dropTag", tagId: t.id });
          if (highlight === myTagHighlight(t.id)) setHighlight(null);
          say(`Deleted the tag "${t.name}".`);
        }
        return problem;
      }}
    />
  );
}

/** A short list of names and counts: the slim version of Top tags and My tags in a narrow side column. */
function SlimList({ items, highlight, onPick, empty }: { items: { key: string; label: string; count: number; value: string }[]; highlight: string | null; onPick: (value: string) => void; empty: string }) {
  if (!items.length) return <p className="text-[13px] opacity-60">{empty}</p>;
  return (
    <ul className="text-[13px]">
      {items.map((t) => (
        <li key={t.key}>
          <button
            type="button"
            onClick={() => onPick(t.value)}
            aria-pressed={highlight === t.value}
            title={`Highlight the cards tagged ${t.label}`}
            className={`flex min-h-8 w-full items-center justify-between gap-1 rounded px-1 text-left hover:bg-foreground/5 ${highlight === t.value ? "bg-amber-400/20" : ""}`}
          >
            <span className="truncate">{t.label}</span>
            <span className="shrink-0 tabular-nums opacity-60">{t.count}</span>
          </button>
        </li>
      ))}
    </ul>
  );
}

/**
 * The deck page's movable panels (M5b), for the shared layout shell. Roles, Top tags and My tags have slim versions
 * for a narrow side column (the left column's standard width); My tags is only for the deck's owner, and the card
 * preview only while Preview is Docked.
 */
export function useDeckPanels(): ShellPanel[] {
  const ed = useEditor();
  const { highlight, toggleHighlight, ownerOnly, previewMode } = ed;
  const panels: ShellPanel[] = [
    {
      id: "roles",
      title: "Roles",
      slim: true,
      render: ({ stage, expand }) =>
        stage === "full" ? (
          <RolesPanel hideTitle />
        ) : (
          <RoleRail
            compact={stage === "compact"}
            roles={ed.shownRoles}
            counts={ed.counts}
            highlight={highlight}
            tags={[]}
            onHighlightRole={(key) => toggleHighlight(`role:${key}`)}
            onHighlightTag={toggleHighlight}
            onExpand={expand}
            readOnly={ed.ownerOnly}
          />
        ),
    },
    {
      id: "tags",
      title: "Top tags",
      slim: true,
      render: ({ stage }) =>
        stage === "full" ? (
          <TopTagsPanel hideTitle />
        ) : (
          <SlimList
            items={ed.shownThemes.slice(0, 6).map((t) => ({ key: t.key, label: prettyTag(t.label), count: t.count, value: highlightValue(t) }))}
            highlight={highlight}
            onPick={toggleHighlight}
            empty="Tags show once the deck has cards."
          />
        ),
    },
  ];
  if (!ownerOnly)
    panels.push({
      id: "mine",
      title: "My tags",
      slim: true,
      render: ({ stage }) =>
        stage === "full" ? (
          <MyTagsSection hideTitle />
        ) : (
          <SlimList
            items={ed.myTags.tags.map((t) => ({ key: t.id, label: t.name, count: ed.myTagCounts[t.id] ?? 0, value: myTagHighlight(t.id) }))}
            highlight={highlight}
            onPick={toggleHighlight}
            empty="None yet. Add one from a card."
          />
        ),
    });
  if (previewMode === "docked") panels.push({ id: "preview", title: "Card preview", render: () => <PreviewBody /> });
  return panels;
}

/** Narrower screens: roles stay in view as a strip; targets and tags sit behind one row of tabs. */
const TAB_NAMES = { roles: "Roles", tags: "Top tags", mine: "My tags" } as const;

export function NarrowPanels() {
  const ed = useEditor();
  const { roles, counts, highlight, toggleHighlight, fold, setFold, ownerOnly, layout } = ed;
  // In the order you chose (Layout), leaving out hidden panels; the card preview is for mice, not phones.
  const tabs = shownPanels(layout).filter((id): id is keyof typeof TAB_NAMES => id in TAB_NAMES && (id !== "mine" || !ownerOnly));
  const showRoles = layout.place.roles !== "hidden";
  return (
    <>
      {showRoles && roles.length > 0 && (
        <div className="mb-1.5 flex items-baseline justify-between gap-2 xl:hidden">
          <h2 className="display text-lg">What this deck needs</h2>
          <span className="text-[13px] opacity-75">
            {roles.filter((r) => (counts[r.key] ?? 0) >= r.target).length} of {roles.length} roles met
            {roles.some((r) => roleTone(r.key, counts[r.key] ?? 0, r.target) === "warn") && <span className="text-amber-700 dark:text-amber-400"> · extra lands</span>}
          </span>
        </div>
      )}
      {showRoles && roles.length > 0 && (
        <ul
          aria-label="Roles"
          // The fade on the right edge says there's more to swipe to (Dec 5, 2026 review: the strip cut off mid-number).
          className="no-scrollbar -mx-4 mb-2 flex gap-2 overflow-x-auto px-4 pb-1 [mask-image:linear-gradient(to_right,#000_80%,transparent)] sm:mx-0 sm:px-0 sm:[mask-image:none] xl:hidden"
        >
          {/* Design refresh (option E): roles that are short come first, since they're the ones you'd tap. */}
          {[...roles]
            .sort((a, b) => Number((counts[a.key] ?? 0) >= a.target) - Number((counts[b.key] ?? 0) >= b.target))
            .map((r) => {
              const n = counts[r.key] ?? 0;
              return (
                <li key={r.key} className="shrink-0">
                  <button
                    type="button"
                    onClick={() => toggleHighlight(`role:${r.key}`)}
                    aria-pressed={highlight === `role:${r.key}`}
                    title={`Highlight the ${r.name} cards`}
                    className={`panel block min-h-11 min-w-24 px-3 py-1.5 text-left text-[13px] ${highlight === `role:${r.key}` ? "border-accent bg-accent/10" : ""}`}
                  >
                    <span className="flex justify-between gap-2">
                      <span className="font-medium">{r.name}</span>
                      <RoleCount roleKey={r.key} count={n} target={r.target} />
                    </span>
                    <span aria-hidden className="mt-1 block h-1 overflow-hidden rounded-full bg-foreground/10">
                      <span className="block h-full" style={{ width: `${Math.min(100, r.target ? (n / r.target) * 100 : 100)}%`, background: roleColor(r.name) }} />
                    </span>
                  </button>
                </li>
              );
            })}
        </ul>
      )}
      <div className="mb-3 flex gap-2 xl:hidden">
        {tabs.map((id) => (
          <FoldTab key={id} active={fold === id} onClick={() => setFold(fold === id ? null : id)}>
            {TAB_NAMES[id]}
          </FoldTab>
        ))}
      </div>
      {fold && tabs.includes(fold) && (
        <div className="panel mb-4 p-3 xl:hidden">
          {fold === "roles" && <RolesPanel hideTitle />}
          {fold === "tags" && <TopTagsPanel hideTitle />}
          {fold === "mine" && !ownerOnly && <MyTagsSection hideTitle />}
        </div>
      )}
    </>
  );
}
