# Scanner, browser side (`src/lib/scan/`)

Camera loops and browser-only helpers for the card scanner. The math is pure in `src/core/scan/` (README there); the
models are trained in `ml/` and hosted on Cloudflare R2.

| File | What |
| --- | --- |
| `use-card-scanner.ts` | The user-facing scanner's loop, tray and state (drawn by `src/components/card-scanner.tsx`) |
| `use-model-scanner.ts` | Scan lab, Scanner v0.1: loop, scoring, test captures |
| `use-scan-lab.ts`, `pipeline.ts`, `frames.ts`, `lab-images.ts` | Scan lab's older OCR methods (Tesseract, auto scan, crop pictures) |
| `torch.ts` | The phone light while the scanner holds the camera |
| `gpu-tip.ts` | Browser steps when the scanner runs without the graphics card |

The model runtime (onnxruntime-web, WebGPU first) lives in `src/lib/scan/model/` and `src/core/scan/model/`.
History and numbers: `docs/features/scanner.md`, `docs/scanner-model-spec.md`.
