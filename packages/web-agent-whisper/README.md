# @cuatoi/web-agent-whisper

Voice dictation and agent speech for the web-agent chat composer.

- **Dictation (`whisperDictation`)** — the user presses the microphone button,
  speaks, and presses it again. Whisper `base.en` (the default) turns English
  speech into text at the caret. You can copy another Whisper model, including a
  multilingual one. With `tinyasrRuntime()`, dictation also listens in
  Vietnamese and Chinese, and the user chooses the language on the microphone
  button. Dictation never sends the message, and no audio leaves the page.
- **Agent voice (`agentVoice`)** — adds a speaker button, a language menu on the
  speaker and a `say` tool that speaks short updates with the Kitten TTS 2 model
  (English, about 23 MB) when you pass `kittenRuntime()`, with Pocket Voices
  (Vietnamese and Chinese, about 14 MB per language) when you pass
  `pocketRuntime()`, or with Kokoro (about 326 MB) when you pass
  `kokoroRuntime()`. The agent answers in the language the user chose on the
  speaker. The browser's `speechSynthesis` engine speaks without a runtime, or
  when a voice model cannot load.
- **Live mode (`liveMode`)** — adds a button for a spoken conversation. It uses
  the dictation model and Silero speech detection, turns the agent voice on, and
  adds short instructions for the agent. A pause sends what the user said.

## Install

```bash
npm install @cuatoi/web-agent-core @cuatoi/web-agent-lit @cuatoi/web-agent-whisper lit-html
```

The Kitten and Kokoro voices also need the package `kokoro-js`. It is an
optional peer dependency, so `npm install` does not add it. Add it when you use
a voice runtime:

```bash
npm install kokoro-js@1.2.1
```

The model files are not in the npm package. The `copy-assets` command downloads
Whisper `base.en`, Silero VAD and the Kitten voice, or takes them from a local
folder. Add `--tts kokoro-v1.0` for Kokoro. See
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
import { kittenRuntime } from "@cuatoi/web-agent-whisper/kitten";

const voice = agentVoice({ defaultOn: false, runtimes: [kittenRuntime()] });
panel.attachmentProviders = [whisperDictation({ baseUrl: "/web-agent-whisper/" }), voice.toggle];
panel.toolProviders = [voice.toolProvider]; // the say tool with the `model` parameter
```

With `kittenRuntime()` the voice uses Kitten (English). `pocketRuntime()` from
`@cuatoi/web-agent-whisper/pocket` adds Vietnamese and Chinese without
`kokoro-js`. `kokoroRuntime()` from `@cuatoi/web-agent-whisper/kokoro` uses
Kokoro instead, for a fast computer. Without a runtime, the voice uses the
browser's `speechSynthesis` engine only. A build without `/kitten` holds no
Kitten code, a build without `/pocket` holds no Pocket code, and a build without
`/kokoro` holds no `kokoro-js` code.

Add live mode, a spoken conversation with the agent. One button turns on the
microphone, the agent voice and short instructions for the agent. A pause sends
what the user said:

```ts
import { agentVoice, liveMode, whisperDictation } from "@cuatoi/web-agent-whisper";
import { kittenRuntime } from "@cuatoi/web-agent-whisper/kitten";

const dictation = whisperDictation({ baseUrl: "/web-agent-whisper/" });
const voice = agentVoice({ defaultOn: false, runtimes: [kittenRuntime()] });
panel.attachmentProviders = [dictation, voice.toggle, liveMode({ dictation, voice })];
panel.toolProviders = [voice.toolProvider];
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
- [Agent voice](docs/agent-voice.md) — the Kitten and Kokoro voices, the voice
  languages, the preferred-language text, the system voice, the `say` tool, the
  speaker button, options, errors, the licence and browser limits.
- [Live voice conversation](docs/live-mode.md) — the button states, every option,
  the pause send, stop cases, headphones, privacy and common problems.

## License

Apache-2.0. See `NOTICE` for the runtime and model notices.
