---
"@cuatoi/web-agent-core": patch
---

Core removes hidden prompt text from the display text that an `onUserPrompt` handler returns, so a handler that builds its display text from `parts` no longer shows the text that Live and the agent voice add for the model only.
