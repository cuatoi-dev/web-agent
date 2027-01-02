---
title: Whisper dictation package docs
---

# @cuatoi/web-agent-whisper — documentation

This package adds voice dictation to the web-agent chat composer. The user
presses the microphone button, speaks, and presses it again. The browser turns
the speech into text with the Whisper `base.en` model by default. You can copy
another Whisper model instead, including a multilingual one. The text goes into
the composer at the caret. The user reads it and sends it.

All the work happens in the browser. No audio leaves the page, and no request
leaves your own web server. The default model understands English only.

The package also adds the agent voice: a `say` tool that speaks short updates
with the Kitten TTS 2 model by default, or with Kokoro, and a speaker button that
turns it on and off for the current chat. The user chooses the voice language on
the speaker, and the agent answers in it. When a voice model cannot load, the
browser's own speech engine speaks.

Live mode adds a button that starts a spoken conversation: it opens the
microphone, turns the agent voice on, and sends each piece of speech after a
pause.

## Guides

| Page | What it covers |
|---|---|
| [Getting started with dictation](./dictation-setup.md) | Install, copy the model files to your web server, set the response headers, add the button, the webpack setting, the Content Security Policy, offline networks and common problems |
| [Agent voice](./agent-voice.md) | The `say` tool, the speaker button, the voice languages and the preferred-language text, the Kitten, Pocket and Kokoro voices, the system voice, every option and the exported names |
| [Live voice conversation](./live-mode.md) | One button for a spoken conversation: setup, button states, every option, the pause send, stop cases, headphones, privacy and common problems |
| [Dictation options and API](./dictation-options.md) | Every option, label and error code, what each state looks like, and the exported names |
| [Languages and models](./languages.md) | A new webpack project that listens and speaks in Vietnamese, also with no internet; the model list and how to choose; the runtimes and their `npm install`; the language menus; `words`; sizes and memory; the headers; licences; your own models and engines |

## Related packages

- `@cuatoi/web-agent-core` — the agent loop and the `AttachmentProvider` interface this package implements
- `@cuatoi/web-agent-lit` — the sample chat UI that shows the microphone button
