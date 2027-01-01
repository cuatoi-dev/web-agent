# @cuatoi/web-agent-whisper

Voice dictation and agent speech for the web-agent chat composer.

- **Dictation (`whisperDictation`)** — the user presses the microphone button,
  speaks, and presses it again. Whisper `base.en` (the default) turns English
  speech into text at the caret. You can copy another Whisper model, including a
  multilingual one. With `tinyasrRuntime()`, dictation also listens in
  Vietnamese and Chinese, and the user chooses the language on the microphone
  button. Dictation never sends the message, and no audio leaves the page.
- **Agent voice (`agentVoice`)** — adds a speaker button and a `say` tool that
  speaks short updates with the Kokoro model in a Web Worker, from your own web
  server, when you pass `kokoroRuntime()`. The browser's `speechSynthesis`
  engine speaks without it, when the model cannot load, or when you set
  `kokoro: false`.
- **Live mode (`liveMode`)** — adds a button for a spoken conversation. It uses
  the dictation model and Silero speech detection, turns the agent voice on, and
  adds short instructions for the agent. A pause sends what the user said.

## Install

```bash
npm install @cuatoi/web-agent-core @cuatoi/web-agent-lit @cuatoi/web-agent-whisper lit-html
```

The Kokoro voice also needs the package `kokoro-js`. It is an optional peer
dependency, so `npm install` does not add it. Add it when you use the Kokoro
voice:

```bash
npm install kokoro-js@1.2.1
```

The model files are not in the npm package. The `copy-assets` command downloads
Whisper `base.en`, Silero VAD and the Kokoro voice, or takes them from a local
folder. See
[Getting started with dictation](docs/dictation-setup.md).

## Use it

Copy the model and runtime files to your web server:

```bash
npx web-agent-whisper copy-assets ./dist/web-agent-whisper
```

To use another model, add `--whisper <model>`, for example
`--whisper onnx-community/whisper-small.en`, or a local folder.

Add these two response headers to your web server, on every response:

```text
Cross-Origin-Opener-Policy: same-origin
Cross-Origin-Embedder-Policy: require-corp
```

Without them the speech models use one thread. [Getting started with dictation](docs/dictation-setup.md#3-set-the-response-headers)
has examples for Express, nginx, Caddy and the webpack development server, the
measured times and what the headers can block.

Add the button to the chat panel:

```ts
import { whisperDictation } from "@cuatoi/web-agent-whisper";

panel.attachmentProviders = [whisperDictation({ baseUrl: "/web-agent-whisper/" })];
```

Add the agent voice (speaker button and `say` tool):

```ts
import { agentVoice } from "@cuatoi/web-agent-whisper";
import { kokoroRuntime } from "@cuatoi/web-agent-whisper/kokoro";

const voice = agentVoice({ defaultOn: false, runtimes: [kokoroRuntime()] });
panel.attachmentProviders = [whisperDictation({ baseUrl: "/web-agent-whisper/" }), voice.toggle];
panel.tools = [voice.sayTool];
```

With `kokoroRuntime()` the voice uses Kokoro. Without it, or with
`agentVoice({ kokoro: false })`, the voice uses the browser's `speechSynthesis`
engine only. A build without the `/kokoro` import holds no `kokoro-js` code.

Add live mode, a spoken conversation with the agent. One button turns on the
microphone, the agent voice and short instructions for the agent. A pause sends
what the user said:

```ts
import { agentVoice, liveMode, whisperDictation } from "@cuatoi/web-agent-whisper";
import { kokoroRuntime } from "@cuatoi/web-agent-whisper/kokoro";

const dictation = whisperDictation({ baseUrl: "/web-agent-whisper/" });
const voice = agentVoice({ defaultOn: false, runtimes: [kokoroRuntime()] });
panel.attachmentProviders = [dictation, voice.toggle, liveMode({ dictation, voice })];
panel.tools = [voice.sayTool];
```

`liveMode(options)` returns a `LiveModeProvider`. `LiveModeOptions` describes the
options, `LiveModeLabels` the button strings, and `LiveModeErrorInfo` the object
that `onError` receives. `LiveModeErrorCode` is `"transcribe-failed"`.

The page must use HTTPS or `localhost`. If it sends a Content Security Policy,
`script-src` must allow `'wasm-unsafe-eval'`.

## Documentation

- [Getting started with dictation](docs/dictation-setup.md) — the full setup, the
  webpack setting, the Content Security Policy, offline networks and common
  problems.
- [Dictation options and API](docs/dictation-options.md) — options, labels, error
  codes and exported names.
- [Dictation and Live in several languages](docs/languages.md) — the TinyASR
  runtime, the language menu, `words`, and your own speech engine.
- [Agent voice](docs/agent-voice.md) — the Kokoro voice, the system voice, the
  `say` tool, the speaker button, options, errors, the licence and browser limits.
- [Live voice conversation](docs/live-mode.md) — the button states, every option,
  the pause send, stop cases, headphones, privacy and common problems.

## License

Apache-2.0. See `NOTICE` for the runtime and model notices.
