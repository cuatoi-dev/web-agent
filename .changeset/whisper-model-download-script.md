---
"@cuatoi/web-agent-whisper": minor
---

Switch dictation to Whisper `base.en` and stop bundling model files in an npm
package. `web-agent-whisper copy-assets` now downloads `base.en` and Silero VAD,
checks every hash, writes `models/models.json`, and accepts `--whisper`,
`--whisper-dtype`, `--models` and `--offline`. A new `download-models <dir>`
command fills a folder for machines with no network. `whisperDictation({ language })`
sets the source language for multilingual models.
