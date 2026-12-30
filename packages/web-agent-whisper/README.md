# @cuatoi/web-agent-whisper

Voice dictation and agent speech for the web-agent chat composer.

- **Dictation (`whisperDictation`)** — the user presses the microphone button,
  speaks, and presses it again. Whisper `tiny.en` turns English speech into text
  at the caret. Dictation never sends the message, and no audio leaves the page.
  The dictation model understands English only.
- **Agent voice (`agentVoice`)** — adds a speaker button and a `say` tool that
  speaks short updates with the browser's `speechSynthesis` engine and installed
  local voices only.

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

Add the agent voice (speaker button and `say` tool):

```ts
import { agentVoice } from "@cuatoi/web-agent-whisper";

const voice = agentVoice({ defaultOn: false });
panel.attachmentProviders = [whisperDictation({ baseUrl: "/web-agent-whisper/" }), voice.toggle];
panel.tools = [voice.sayTool];
```

The page must use HTTPS or `localhost`. If it sends a Content Security Policy,
`script-src` must allow `'wasm-unsafe-eval'`.

## Documentation

- [Getting started with dictation](docs/dictation-setup.md) — the full setup, the
  webpack setting, the Content Security Policy, offline networks and common
  problems.
- [Dictation options and API](docs/dictation-options.md) — options, labels, error
  codes and exported names.
- [Agent voice](docs/agent-voice.md) — the `say` tool, the speaker button,
  options, errors, voice selection and browser limits.

## License

Apache-2.0. See `NOTICE` for the runtime and model notices.
