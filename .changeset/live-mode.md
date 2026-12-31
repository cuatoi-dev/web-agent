---
"@cuatoi/web-agent-whisper": minor
---

Add `liveMode()`: one button starts a spoken conversation. Live opens the microphone,
turns the agent voice on, and turns speech into messages with the dictation model and
Silero speech detection. A pause sends the text. It stops when you press the button
again, when you change chat or close the panel, or after five minutes without speech.
`agentVoice()` now also has `isOn(sessionId)` and `setOn(sessionId, on)`.

A worker error that the package handles, for example when a worker stops during its
load, is no longer also reported to the page as an uncaught error.
