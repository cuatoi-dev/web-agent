---
"@cuatoi/web-agent-whisper": minor
---

Add `liveMode()`: one button starts a spoken conversation. Live opens the microphone,
turns the agent voice on, and turns speech into messages with the dictation model and
Silero speech detection. After `pauseMs` (default 500 ms), Live transcribes the whole
message spoken so far and replaces the earlier text in the input box. At 28 s it cuts
at the quietest point of the last second. After `sendAfterMs` (default 2000 ms) of
silence, it sends the message. Before Live sends audio to the speech model, it
shortens a long silence inside a message, because the model can leave out words after one. It stops when you press the button
again, when you change chat or close the panel, or after five minutes without speech.
`agentVoice()` now also has `isOn(sessionId)` and `setOn(sessionId, on)`.

A worker error that the package handles, for example when a worker stops during its
load, is no longer also reported to the page as an uncaught error.
