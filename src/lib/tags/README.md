# Tag hooks (`src/lib/tags/`)

React hooks that load tag data and tag-related settings. Logic is in `src/core/tags/`.

| File | What |
| --- | --- |
| `use-tag-data.ts` | The oracle tag tree (versioned `/api/tag-tree?v=`, cached a year) and the deck's card tags |
| `use-art-tree.ts`, `use-chosen-art-tags.ts` | Art tag ancestry (Flavor mode) and art tags of the chosen printings |
| `use-role-settings.ts` | Role targets, custom and hidden roles, saved per deck |
| `use-my-tags.ts` | My tags: load, create, rename, recolor, rescope, delete |
| `layout-prefs.ts` | Left column width and card preview mode from `tag_view` |
