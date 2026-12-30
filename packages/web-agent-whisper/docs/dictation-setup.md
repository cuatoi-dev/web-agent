---
title: Getting started with dictation
---

# Getting started with dictation

Follow the steps in order. They work with webpack 5, which is the bundler this
package is tested with.

## 1. Install

```bash
npm install @cuatoi/web-agent-core @cuatoi/web-agent-lit @cuatoi/web-agent-whisper lit-html
```

`@cuatoi/web-agent-whisper` lists `@cuatoi/web-agent-whisper-models` as an
optional dependency, at one exact version. The model files are inside that
package (about 45 MB), so there is nothing more to download. Do not install with
`--omit=optional`, or the model files are missing.

## 2. Copy the files to your web server

The page loads the model and the ONNX Runtime files from your own web server.
Copy them after each build:

```bash
npx web-agent-whisper copy-assets ./dist/web-agent-whisper
```

The command writes 14 files, about 56 MB:

| Folder | Contents |
|---|---|
| `models/whisper-tiny.en/` | 12 model files |
| `ort/` | `ort-wasm-simd-threaded.wasm` and `ort-wasm-simd-threaded.mjs` |

Use `--models <dir>` to take the model files from another folder. That folder
must hold `assets/models/whisper-tiny.en`.

You can also copy the files in the webpack build with `copy-webpack-plugin`:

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

With pnpm, add `@cuatoi/web-agent-whisper-models` and `onnxruntime-web` to your
own dependencies first. Otherwise `require.resolve` cannot find them. Use the
same versions that `@cuatoi/web-agent-whisper` lists in its `package.json`.

## 3. Add the microphone button

```ts
import { whisperDictation } from "@cuatoi/web-agent-whisper";

panel.attachmentProviders = [whisperDictation({ baseUrl: "/web-agent-whisper/" })];
```

`panel` is an `<agent-chat-panel>` or a `<web-agent-bubble>`. Create one provider
for each panel. `baseUrl` is the URL of the folder from step 2. If your app runs
under a sub-path, use a relative URL such as `"web-agent-whisper/"`.

The model loads on the first press of the button, not when the page opens. The
user can speak while it loads.

## 4. Add the webpack setting

```js
resolve: { conditionNames: ["onnxruntime-web-use-extern-wasm", "import", "module", "browser", "default"] }
```

Without this setting dictation still works, but webpack adds an unused 20 MB
`.wasm` file to the build output. The page never loads that file.

## 5. Check the page

- **HTTPS.** Browsers give microphone access only to an HTTPS page or to
  `localhost`.
- **Content Security Policy.** If your page sends one, it must allow WebAssembly.
  This policy works when every file comes from the same origin:

  ```text
  default-src 'self'; script-src 'self' 'wasm-unsafe-eval'; worker-src 'self'; connect-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:
  ```

  Send the same header with the JavaScript files, because the model runs in a
  Web Worker.
- **Iframe.** If the page runs in an iframe from another origin, the iframe needs
  `allow="microphone"`.
- **File types.** Serve `.mjs` files as `text/javascript` and `.wasm` files as
  `application/wasm`.

Chrome on Windows and macOS is the target browser.

## Networks with no internet access

At run time, the page requests files only from `baseUrl`. The package turns off
the Hugging Face Hub and the public CDN of the runtime files.

At install time, `@huggingface/transformers` brings in three packages with install
scripts: `onnxruntime-node`, `sharp` and `protobufjs`. The browser build does not
use `onnxruntime-node` or `sharp`, and dictation does not need any of the scripts.
The script in `onnxruntime-node` can download files, so turn install scripts off:

```bash
npm install --ignore-scripts
```

With pnpm, you can also leave out the two unused packages. This saves about
390 MB. Add this to `pnpm-workspace.yaml`:

```yaml
overrides:
  onnxruntime-node: '-'
  sharp: '-'
```

## Your own component set

If you replace the UI elements of `@cuatoi/web-agent-lit` with your own:

- Your icon set must have the names `mic` and `stop`. If a name is missing, the
  button shows the name as text.
- The red listening style applies to the default button only. For your own button,
  style it while the panel contains
  `.wa-dictation-slot[data-state="listening"]`. The button has the attribute
  `data-attachment-provider="whisper-dictation"`.

## Common problems

| What you see | Cause | What to do |
|---|---|---|
| "Speech model failed to load." | A file under `baseUrl` is missing | Open `<baseUrl>models/whisper-tiny.en/config.json` in the browser. If it is not found, repeat step 2 and check `baseUrl`. |
| "Speech model failed to load.", and a Content Security Policy error in the console | The policy blocks WebAssembly | Add `'wasm-unsafe-eval'` to `script-src`. |
| The button is disabled, with the tooltip "Dictation needs an HTTPS page" | The page is on plain HTTP | Use HTTPS or `localhost`. |
| "Microphone access is blocked." | The user or a browser policy refused access | Allow the microphone in the browser's site settings, then press the button again. |
| `copy-assets` says the models package is not installed | Optional dependencies were left out | Install again without `--omit=optional`. |
| Names, amounts or currencies are wrong | `tiny.en` is the smallest Whisper model | Ask the user to check the text before they send it. |
