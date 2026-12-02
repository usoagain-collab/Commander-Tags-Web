# Live Scryfall reads (`src/core/scryfall/`)

Calls to Scryfall's public API that run in the browser (CORS allowed). Bulk files are never read here; the nightly
import does that on the server.

| File | What |
| --- | --- |
| `fetch-retry.ts` | Fetch that waits and retries on 429 / 5xx |
| `card-details.ts` | A card's rules text, faces, legality and rulings for the card sheet |
| `printings.ts` | Every paper printing of a card for the printing picker |
| `catalog.ts` | Type, keyword and set catalogs for search autocomplete |
| `oracle-ids.ts` | Oracle ids matching a Scryfall query (Suggest filters) |

Stay at or under 10 requests a second; a search with no results is HTTP 404 and means empty.
