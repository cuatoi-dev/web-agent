---
"@cuatoi/web-agent-whisper": minor
---

Add a unified model list with runtimes to `web-agent-whisper`. `copy-assets`
and `download-models` now accept `--stt`, `--tts`, `--runtime`, and
`--languages`, and `list-models [--json]` prints all entries. Add TinyASR
(38 packs and engine), Kitten TTS 2 nano (with Kokoro's tokenizer files), and
Pocket Voices (Vietnamese and Chinese). Support fallback links with per-link
size and sha256 overrides. Extend `models/models.json` and `index.json` with
`stt`, `tts` (per-file sha256), and `runtimes`, while keeping `whisper`, `vad`,
and `kokoro` for earlier pages. Split `bin/model-store.mjs` into focused
modules under 500 lines each.
