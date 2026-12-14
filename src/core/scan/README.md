# Scanner math (`src/core/scan/`)

Pure image and matching code for the card scanner, testable without a browser.

| File | What |
| --- | --- |
| `model/` | Scanner v0.1+ (the trained model): catalog search, when it is sure, printing check, 8-bit weights (README inside) |
| `image.ts` | Plain-array image helpers: card edge finding (`houghCorners`, `cardCorners`), straightening, hashes |
| `track.ts` | Steadies the live gold outline |
| `stack.ts` | Median of many video frames for sharper strips |
| `collector-line.ts`, `names.ts` | Scan lab OCR: the corner's collector line, closest card names and set codes |
| `lab-results.ts` | Scan lab scores and the Copy results text |
| `tokens.ts` | Token printings the deck scanner won't add on its own |

The OCR files serve only the admin scan lab; users get the model path. History: `docs/features/scanner.md`.
