# Tag logic (`src/core/tags/`)

Ported from the prototype (`prototype/tag-deck-builder.html`) and tested. Remember: each card is tagged at one level
only; parents are implied by the tree.

| File | What |
| --- | --- |
| `tree.ts` | `TagTree`: parents, children, ancestors, depth; `tagTreeUrl` (versioned file) |
| `roles.ts`, `role-settings.ts` | `STANDARD_ROLES`, `rolesOf`, `buildRoleDefs`; targets, custom and hidden roles |
| `role-subgroups.ts` | Group by Role split into subtags |
| `themes.ts` | Theme tags (score = count × ln(1 + N / tag size)), Gameplay / Flavor, Specific / Broad |
| `my-tags.ts` | My tags: colors, name checks, reading |
| `plays.ts` | The Plays line: archetype, picked tags, steering weight |
| `order.ts` | Saved order of roles and top tags |
| `pretty.ts` | `prettyTag` (every tag shown goes through it) and `roleColor` |

Default role targets are in `src/core/roles.ts`. History: `docs/features/editor.md` (Phase 3 plan) and `docs/features/data-and-hosting.md` (Logic to port).
