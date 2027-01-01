---
"@cuatoi/web-agent-whisper": minor
---

`agentVoice()` now speaks with Kokoro by default. Set `kokoro: false` to use the system voice only and
request no Kokoro file. When the model cannot load, the system voice speaks and `onError` receives
`voice-load` once for each load attempt. The console warning names `web-agent-whisper copy-assets` and
`kokoro: false`. cat-store uses Kokoro with the relative `web-agent-whisper/` base, and its build keeps
`kokoro-js`, `phonemizer`, Transformers.js and ONNX Runtime out of the files the page loads at start.
