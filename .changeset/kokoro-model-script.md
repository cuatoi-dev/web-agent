---
"@cuatoi/web-agent-whisper": minor
---

Include the Kokoro speech model in `web-agent-whisper copy-assets` and
`download-models`. The default model is `kokoro-v1.0` (`kokoro-v1.0.onnx` plus
its three tokenizer and config files) with voice `af_heart` copied from
`kokoro-js` with no download. Add `--kokoro`, `--kokoro-dtype`,
`--kokoro-voices`, `--no-kokoro`, `WEB_AGENT_KOKORO_MODEL`, and
`WEB_AGENT_KOKORO=0`. `models/models.json` and `index.json` gain a `kokoro`
entry when Kokoro is included. A `--models` folder without the Kokoro files now stops the command; add the files or pass `--no-kokoro`.
