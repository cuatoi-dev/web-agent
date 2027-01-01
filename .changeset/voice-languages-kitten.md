---
"@cuatoi/web-agent-whisper": minor
---

The agent voice speaks English with Kitten TTS 2 by default, and the speaker
button has a language menu.

- Kitten: `kittenRuntime()` from `@cuatoi/web-agent-whisper/kitten`, about 23 MB.
  `copy-assets` copies it when no `--tts` model is asked for. Kokoro is copied
  with `--tts kokoro-v1.0` or a `--kokoro...` option, and
  `--no-kokoro` changes nothing then.
- Voice languages: the speaker shows a badge and a right-click menu of the
  languages of the voice models. The choice is saved with the chat as
  `preferences["voice.language"]`, and each message of that chat then carries
  the preferred language as hidden text. `languagePrompt` replaces that text or
  switches it off.
- `say` with `model` speaks one call with that voice; an unknown id returns the
  list of ids and speaks nothing. `AgentVoice` gains `toolProvider`: the `say`
  tool with a `model` enum when two or more voices are there, ready from the
  first turn. Pass it in `toolProviders`.
- At most two voice models are loaded at once. A voice that cannot load falls
  back to the system voice of its language.
- `VoiceRuntime` gains `createVoice(model, ctx)` returning a `VoiceEngine`.
  `AgentVoiceOptions` gains `baseUrl`, `modelUrl`, `wasmUrl`, `language`,
  `languages`, `languagePrompt` and `voices`.
