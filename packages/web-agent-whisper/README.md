# @cuatoi/web-agent-whisper

Voice dictation for the web-agent chat composer. The user presses the microphone
button, speaks, and presses it again. The browser turns the speech into text with
Whisper `tiny.en`, and the text goes into the composer at the caret. Dictation
never sends the message, and no audio leaves the page. The model understands
English only.

## Install

```bash
npm install @cuatoi/web-agent-core @cuatoi/web-agent-lit @cuatoi/web-agent-whisper lit-html
```

The model files come with the optional dependency
`@cuatoi/web-agent-whisper-models`. This package uses one exact version of it.

## Use it

Copy the model and runtime files to your web server:

```bash
npx web-agent-whisper copy-assets ./dist/web-agent-whisper
```

Add the button to the chat panel:

```ts
import { whisperDictation } from "@cuatoi/web-agent-whisper";

panel.attachmentProviders = [whisperDictation({ baseUrl: "/web-agent-whisper/" })];
```

The page must use HTTPS or `localhost`. If it sends a Content Security Policy,
`script-src` must allow `'wasm-unsafe-eval'`.

## Documentation

- [Getting started with dictation](docs/dictation-setup.md) — the full setup, the
  webpack setting, the Content Security Policy, offline networks and common
  problems.
- [Dictation options and API](docs/dictation-options.md) — options, labels, error
  codes and exported names.

## License

Apache-2.0. See `NOTICE` for the runtime and model notices.
