"use client";

// The panels beside the deck (refactor M5a): Roles, Top tags and My tags. Each reads the editor on its own, so the
// layout can put it anywhere: the left column, the narrow screens' fold, and later any place you move it (M5b).
import { customKey, roleNameFromLabel, withoutBracketTargets, withRoleHidden } from "@/core/tags/role-settings";
import { landBaseAbout } from "@/core/deck/land-base-about";
import { myTagHighlight } from "@/core/tags/my-tags";
import { mergeOrder } from "@/core/tags/order";
import { splitKey, themeSettingsToSaved, treeCard } from "@/core/tags/themes";
import { prettyTag, roleColor } from "@/core/tags/pretty";
import { RAIL_COLLAPSED, RAIL_DEFAULT } from "@/lib/tags/layout-prefs";
import { RoleProfile, RoleRail } from "../role-profile";
import { highlightValue, TopTags } from "../top-tags";
import { MyTagsPanel } from "../my-tags-ui";
import { RailHandle } from "../rail-handle";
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

/** Wide screens: the left column, as wide as you drag it. Narrow widths show only the roles and a few tags. */
export function LeftRail() {
  const ed = useEditor();
  const { stage, highlight, toggleHighlight, setRail } = ed;
  return (
    <aside className="relative hidden min-w-0 xl:block">
      <RailHandle onDrag={ed.dragRail} onDone={setRail} />
      <div className="sticky top-6 max-h-[calc(100vh-3rem)] overflow-y-auto pb-6 pr-1">
        {stage !== "full" ? (
          <RoleRail
            compact={stage === "compact"}
            roles={ed.shownRoles}
            counts={ed.counts}
            highlight={highlight}
            tags={ed.shownThemes.slice(0, 6).map((t) => ({ key: t.key, label: prettyTag(t.label), count: t.count, value: highlightValue(t) }))}
            onHighlightRole={(key) => toggleHighlight(`role:${key}`)}
            onHighlightTag={toggleHighlight}
            onExpand={() => setRail(RAIL_DEFAULT)}
          />
        ) : (
          <>
            <button type="button" onClick={() => setRail(RAIL_COLLAPSED)} className="mb-2 min-h-8 text-[13px] underline opacity-80 hover:opacity-100" title="Shrink this column so the cards get the room">
              ‹ Collapse
            </button>
            {/* Dragged wider, the panel flows into more columns, so more of it shows at once. */}
            <div className="gap-x-6 [column-width:250px] [&_h2]:break-after-avoid [&_li]:break-inside-avoid">
              <RolesPanel />
              <div className="mt-6 border-t border-foreground/10 pt-4">
                <TopTagsPanel />
              </div>
              {!ed.ownerOnly && (
                <div className="mt-6 border-t border-foreground/10 pt-4">
                  <MyTagsSection />
                </div>
              )}
            </div>
          </>
        )}
      </div>
    </aside>
  );
}

/** Narrower screens: roles stay in view as a strip; targets and tags sit behind one row of tabs. */
export function NarrowPanels() {
  const ed = useEditor();
  const { roles, counts, highlight, toggleHighlight, fold, setFold, ownerOnly } = ed;
  return (
    <>
      {roles.length > 0 && (
        <div className="mb-1.5 flex items-baseline justify-between gap-2 xl:hidden">
          <h2 className="display text-lg">What this deck needs</h2>
          <span className="text-[13px] opacity-75">
            {roles.filter((r) => (counts[r.key] ?? 0) >= r.target).length} of {roles.length} roles met
          </span>
        </div>
      )}
      {roles.length > 0 && (
        <ul aria-label="Roles" className="no-scrollbar -mx-4 mb-2 flex gap-2 overflow-x-auto px-4 pb-1 sm:mx-0 sm:px-0 xl:hidden">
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
                    className={`panel block min-h-11 min-w-24 px-3 py-1.5 text-left text-[13px] ${highlight === `role:${r.key}` ? "border-gold bg-gold/10" : ""}`}
                  >
                    <span className="flex justify-between gap-2">
                      <span className="font-medium">{r.name}</span>
                      <span className={`tabular-nums ${n < r.target ? "text-amber-400" : "text-green-400"}`}>
                        {n}/{r.target}
                      </span>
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
        <FoldTab active={fold === "roles"} onClick={() => setFold(fold === "roles" ? null : "roles")}>
          Roles
        </FoldTab>
        <FoldTab active={fold === "tags"} onClick={() => setFold(fold === "tags" ? null : "tags")}>
          Top tags
        </FoldTab>
        {!ownerOnly && (
          <FoldTab active={fold === "mine"} onClick={() => setFold(fold === "mine" ? null : "mine")}>
            My tags
          </FoldTab>
        )}
      </div>
      {fold && (
        <div className="panel mb-4 p-3 xl:hidden">
          {fold === "roles" && <RolesPanel hideTitle />}
          {fold === "tags" && <TopTagsPanel hideTitle />}
          {fold === "mine" && !ownerOnly && <MyTagsSection hideTitle />}
        </div>
      )}
    </>
  );
}
