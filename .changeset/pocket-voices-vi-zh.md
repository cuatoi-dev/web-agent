---
"@cuatoi/web-agent-whisper": minor
---

Add the Pocket Voices runtime (`@cuatoi/web-agent-whisper/pocket`) for Vietnamese (`pocket-vi`, v0.2.3) and Mandarin Chinese (`pocket-zh`), about 14 MB per language with no extra npm package:

- `pocketRuntime()` loads `model`, `g2p`, and `lexicon` (Vietnamese) or `normalize` (Chinese) from `models.json`, verifies every file's sha256 before loading text-rule scripts via `import()` from the same address, and runs inference on ONNX Runtime Web (one thread, works under `script-src 'self' 'wasm-unsafe-eval'`).
- Rewrites `ngày d/m` (for example `ngày 15/1`) to `ngày d tháng m` before calling `pocket-vi`'s `g2p.js`.
- Uses neutral `[1, 0, 0]` stress rows for `pocket-zh` and notes in the `say` tool's `model` description to write names, terms and numbers in Chinese.
- Applies a fixed gain per speaker so Kitten and both Pocket Voices play at about the same loudness (near -20 dBFS mean speech level); Kokoro is unchanged.
- Adds the missing-runtime console hint for `pocket`, bundle checks confirming builds without `/pocket` hold no Pocket code, and documentation covering voice limitations and licensing.
