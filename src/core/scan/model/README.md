# Scanner model logic (`src/core/scan/model/`)

The pure half of the trained scanner. The browser half (onnxruntime-web, Web Worker) is in `src/lib/scan/model/`.

| File | What |
| --- | --- |
| `catalog.ts` | Every printing's fingerprint (115,080 rows, 128 numbers at 8 bits) and the nearest-match search |
| `decide.ts` | When the scanner is sure (frames averaged, margin to the next artwork, agreement) |
| `printing.ts` | Which printing of the winning artwork: tile votes, collector strip, promo prior (the TypeScript is the reference; keep `ml/scanner/printing.py` in step) |
| `q8.ts` | Rebuilds the fp16 recognizer weights from the 8-bit download |
| `results.ts` | The scan lab's per-scan records |

Model files and versions: `docs/features/scanner.md`, `docs/scanner-model-spec.md`, `ml/README.md`.
