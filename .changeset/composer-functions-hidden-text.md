---
"@cuatoi/web-agent-core": minor
"@cuatoi/web-agent-lit": minor
"@cuatoi/web-agent-whisper": minor
---

Attachment providers can call `getText()`, `appendText(text)` and `submit()` on the
composer, and set `active` in `view()` while they work. An `onUserPrompt` handler can
add text that only the model sees: list it under `HIDDEN_PROMPT_TEXT_KEY`.
