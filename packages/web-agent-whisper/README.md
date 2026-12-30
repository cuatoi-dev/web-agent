# @cuatoi/web-agent-whisper

This package adds a microphone button to the web-agent chat composer. You press the button, speak, and press it again. The browser transcribes your speech with Whisper `tiny.en`, and the text is inserted at the caret in the composer. The text is never sent for you, and no audio leaves the page.

## Install

```bash
pnpm add @cuatoi/web-agent-whisper @cuatoi/web-agent-whisper-models
```

The published models package includes the model files, so you have nothing more to download. This package lists one exact version of it as an optional dependency, because the two are tested together.

## Use it

```ts
import { whisperDictation } from "@cuatoi/web-agent-whisper";

panel.attachmentProviders = [whisperDictation({ baseUrl: "/web-agent-whisper/" })];
```

## Options

All options are optional.

| Option | Default | Meaning |
|---|---|---|
| `baseUrl` | `"/web-agent-whisper/"` | Folder that holds `models/` and `ort/`. |
| `modelUrl` | `baseUrl + "models/"` | Overrides only the model folder. |
| `wasmUrl` | `baseUrl + "ort/"` | Overrides only the ONNX Runtime folder. |
| `maxSeconds` | `120` | Recording stops and transcribes by itself at this length. |
| `labels` | English strings | Replaces any of the strings below. Missing keys keep the default. |
| `onError` | none | Called with `{ code, message }` for every error shown. |

### Labels

`loadingModel` contains the text `{pct}`, which is replaced by the load percent.

| Key | English default |
|---|---|
| `dictate` | Dictate |
| `stop` | Stop dictation |
| `listening` | Listening... |
| `loadingModel` | Loading speech model {pct}% |
| `transcribing` | Transcribing... |
| `micBlocked` | Microphone access is blocked. |
| `micBlockedHelp` | Allow the microphone for this site in the browser's site settings. Then press the microphone button again. |
| `noMic` | No microphone found. |
| `noMicHelp` | Connect a microphone. Then press the microphone button again. |
| `modelLoad` | Speech model failed to load. |
| `modelLoadHelp` | The speech model files did not load from the server. Your recording is kept. Press Retry to transcribe it again. |
| `noSpeech` | No speech heard. |
| `noSpeechHelp` | The recording was silent. Speak closer to the microphone and try again. |
| `retry` | Retry |
| `help` | Help |
| `needsHttps` | Dictation needs an HTTPS page |
| `needsMicApi` | Dictation needs a browser with microphone access |
| `needsWasm` | Dictation needs a browser with WebAssembly |

### Error codes

`onError` receives one of four codes.

| Code | Message |
|---|---|
| `mic-blocked` | Microphone access is blocked. |
| `no-mic` | No microphone found. |
| `model-load` | Speech model failed to load. |
| `no-speech` | No speech heard. |

## Serve the files

The page loads the model and the ONNX Runtime files from your own web server. Copy them with the `copy-assets` command:

```bash
npx web-agent-whisper copy-assets ./dist/web-agent-whisper/
```

Use `--models <dir>` to take the model files from another folder. That folder must hold `assets/models/whisper-tiny.en`.

The command writes the model files to `models/` and two runtime files to `ort/`:
`ort-wasm-simd-threaded.wasm` and `ort-wasm-simd-threaded.mjs`. If the models are not prepared, the command stops with an error that says so.

To copy the same files in a webpack build, use `copy-webpack-plugin`:

```js
const path = require("node:path");
const CopyPlugin = require("copy-webpack-plugin");
const models = path.dirname(require.resolve("@cuatoi/web-agent-whisper-models/manifest.json"));
const ort = path.dirname(require.resolve("onnxruntime-web"));
new CopyPlugin({ patterns: [
  { from: path.join(models, "assets/models"), to: "web-agent-whisper/models" },
  { from: path.join(ort, "ort-wasm-simd-threaded.wasm"), to: "web-agent-whisper/ort/" },
  { from: path.join(ort, "ort-wasm-simd-threaded.mjs"), to: "web-agent-whisper/ort/" },
] });
```

Run `require.resolve` in the host's webpack config. With pnpm, list both packages as your own dependencies.

## Webpack setting for a smaller build

Add this setting to your webpack configuration:

```js
resolve: { conditionNames: ["onnxruntime-web-use-extern-wasm", "import", "module", "browser", "default"] }
```

Without it, webpack copies an unused 20 MB `.wasm` file into the build output. The page never loads that file.

## Requirements

- An HTTPS page, or `localhost`.
- A browser with `getUserMedia`, `MediaRecorder`, WebAssembly and module workers.
- Chrome on Windows and macOS are the target browsers.

On a page that cannot dictate, the microphone button is disabled and its tooltip gives the reason.

## Offline use

No request leaves `baseUrl`. The package always turns off the Hugging Face Hub and the default jsDelivr location of the runtime files.

## API reference

- `whisperDictation(options)` returns the attachment provider.
- `DEFAULT_WHISPER_LABELS` holds the English strings.
- `WhisperDictationOptions` describes the options.
- `WhisperDictationLabels` describes the labels.
- `WhisperDictationErrorInfo` is the object that `onError` receives.
- `WhisperDictationErrorCode` is the union of the four error codes.
- `WhisperDictationProvider` is the type of the returned provider.

## Licence

Apache-2.0. See `NOTICE` for the runtime and model notices.
