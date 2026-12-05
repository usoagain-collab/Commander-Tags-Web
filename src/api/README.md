# Data API (`src/api/`)

The only code in the site that talks to Supabase. Screens, hooks and lib code call feature modules here; ESLint
blocks Supabase imports, `.rpc(...)` and `.from("table")` everywhere else in `src/` (the engine has its own rules).

## Using it

| Where you are | Call |
| --- | --- |
| Client component or browser hook | `const api = browserApi()` from `@/api/browser` (one shared instance; Supabase itself loads on the first call, so every browser call returns a promise, `realtime.channel` and `storage.avatarUrl` included) |
| Server component, route handler, server action (as the signed-in visitor) | `const api = await serverApi()` from `@/api/server` |
| Public cached page (static or ISR, no cookies) | `anonApi()` from `@/api/anon` |
| Service role (server only, after an auth or admin check) | `adminApi()` from `@/api/admin` |

Then `api.<module>.<function>(...)`, for example `api.decks.update(id, { name })` or `api.cards.summaries(ids)`.
Every function is `async`, so a query always runs (the old "builder only sends when awaited" trap is gone), and
it returns Supabase's own `{ data, error }` unless its comment says otherwise. Lib code that needs data takes an
`api: Api` argument (`import type { Api } from "@/api"`), so tests can pass a fake.

`getCurrentUser()` and `getProfileLook()` are exported from `@/api/server` too.

## Adding a call

1. Put it in the feature module it belongs to (`decks.ts`, `cards.ts`, ...), or make a new `kebab-name.ts`
   whose functions all take `db: Db` first: `export async function thing(db: Db, ...)`.
2. For a new module, run `node scripts/api-index.mjs`. It rewrites `index.ts`, and the module shows up as
   `api.kebabName`. Never edit `index.ts` by hand.
3. Keep calls small and named for what they do; batching rules (100 ids per `.in()`) live here, not in screens.

## Database types

`database.types.ts` is generated from the live database, so table rows and function arguments are checked.
Regenerate it after every migration, with either:

- the Supabase MCP tool `generate_typescript_types` (project `edsjqsnsobmryltrwsca`), saving its output over the
  file and keeping the one-line header comment, or
- `npx supabase gen types typescript --project-id edsjqsnsobmryltrwsca > src/api/database.types.ts` (needs
  `supabase login`), then put the header back.

Generated types make every SQL function argument non-null and every view column nullable. Where SQL accepts null,
pass `sqlNull` (from `./db`); where a view row is really a known shape, cast it once here in the module.

## Clients

`supabase/` holds the four raw clients (`client.ts` browser, `server.ts` per visitor, `anon.ts` public,
`admin.ts` service role, server-only) plus `middleware.ts` (session refresh) and `user.ts` (`getCurrentUser`).
Only this folder and `src/middleware.ts` import them.
