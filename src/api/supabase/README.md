# Supabase clients (`src/api/supabase/`)

The raw clients. Only `src/api/` imports them; everything else uses `browserApi()`, `serverApi()`, `anonApi()` or
`adminApi()` (see `../README.md`).

| File | What |
| --- | --- |
| `client.ts` | Browser client |
| `server.ts` | Server client with the visitor's cookies |
| `anon.ts` | Signed-out client for cached public pages |
| `admin.ts` | Service-role client, server only |
| `middleware.ts` | Refreshes the session cookie, used by `src/middleware.ts` |
| `user.ts` | `getCurrentUser()` (React `cache` + `getClaims()`, checked locally; use it, not `getUser()`) |
| `profile.ts` | `getProfileLook()` for the look cookies |
