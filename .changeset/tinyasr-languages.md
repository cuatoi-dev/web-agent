---
"@cuatoi/web-agent-whisper": minor
---

Dictation and Live listen in several languages. `whisperDictation()` takes `runtimes`, and the new entry
`@cuatoi/web-agent-whisper/tinyasr` exports `tinyasrRuntime()`, which runs the TinyASR models of `models.json`
(English, Vietnamese, Chinese) in a worker on one thread. With two or more languages, the microphone shows a
language badge and a menu; the choice is saved with each chat under `preferences["speech.language"]`. Live listens
in the microphone's language. `words` gives the engine terms to prefer (TinyASR uses the first 20). A host can pass
its own `SttRuntime`. `languages` limits the menu to the languages the host names, in its order.

`kokoro-js` is now an optional peer dependency. Install it with `npm install kokoro-js@1.2.1` and pass
`agentVoice({ runtimes: [kokoroRuntime()] })`, from the new entry `@cuatoi/web-agent-whisper/kokoro`, to keep the
Kokoro voice. Without it the system voice speaks, and one console warning names the import when `models.json` has a
Kokoro voice. `copy-assets` with a Kokoro model stops before any download when `kokoro-js` is not installed.
`models.json` without `whisper` is now accepted by the page and the speech detector.
