---
title: Whisper dictation package docs
---

# @cuatoi/web-agent-whisper — documentation

This package adds voice dictation to the web-agent chat composer. The user
presses the microphone button, speaks, and presses it again. The browser turns
the speech into text with the Whisper `tiny.en` model, and the text goes into
the composer at the caret. The user reads it and sends it.

All the work happens in the browser. No audio leaves the page, and no request
leaves your own web server. The model understands English only.

The package also adds the agent voice: a `say` tool that speaks short updates
with the browser's speech engine, and a speaker button that turns it on and off
for the current chat.

## Guides

| Page | What it covers |
|---|---|
| [Getting started with dictation](./dictation-setup.md) | Install, copy the model files to your web server, add the button, the webpack setting, the Content Security Policy, offline networks and common problems |
| [Agent voice](./agent-voice.md) | The `say` tool, the speaker button, every option and the exported names |
| [Dictation options and API](./dictation-options.md) | Every option, label and error code, what each state looks like, and the exported names |

## Related packages

- `@cuatoi/web-agent-whisper-models` — the Whisper model files. It has its own version number.
- `@cuatoi/web-agent-core` — the agent loop and the `AttachmentProvider` interface this package implements
- `@cuatoi/web-agent-lit` — the sample chat UI that shows the microphone button
