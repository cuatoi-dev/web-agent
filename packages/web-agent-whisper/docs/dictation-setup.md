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

For the Kitten and Kokoro voices, also install `kokoro-js`. It is an optional peer
dependency, so the command above does not add it:

```bash
npm install kokoro-js@1.2.1
```

The model files are not in the npm package. You download them in step 2.

## 2. Copy the files to your web server

The page loads the model, the Silero voice activity file and the ONNX Runtime
files from your own web server. Copy them after each build:

```bash
npx web-agent-whisper copy-assets ./dist/web-agent-whisper
```

The command downloads the Whisper speech model and its tokenizer files from
Hugging Face and the Silero file from GitHub. It also downloads the default
Kitten voice (`kitten-nano-en`, about 23 MB): the model file and its voice file
from Hugging Face, and the two tokenizer files of Kokoro from Hugging Face. It
checks the size and sha256 hash of every file, then copies them into your
folder. The cache folder is `.cache/web-agent/models` under your home folder. A
second run uses the cache and makes no network request.

The default models are `whisper-base.en` and `kitten-nano-en`. The output holds
about 120 MB:

| Folder | Contents |
|---|---|
| `models/whisper-base.en/` | 12 model files of `whisper-base.en` |
| `models/silero-vad/` | `silero_vad_v5.onnx` |
| `models/kitten-nano-en/` | `kitten_tts_2_nano_en.onnx`, `voices_en.npz`, `tokenizer.json` and `tokenizer_config.json` |
| `models/models.json` | the chosen models, their types and the voice list |
| `ort/` | `ort-wasm-simd-threaded.wasm` and `ort-wasm-simd-threaded.mjs` |

For the much larger Kokoro voice, ask for it with `--tts kokoro-v1.0` or
`--kokoro kokoro-v1.0`. The command then needs the `kokoro-js` package: without
it, it stops before any download and says what to do. It copies the `af_heart`
voice file from the installed `kokoro-js` package, so the voice needs no
download. See "Choose a Kokoro model" below.

The command copies the Silero file when you choose at least one `--stt` model.
It copies the `ort/` folder when it copies Silero or a model whose runtime is
not `tinyasr`. When both `--stt none` and `--tts none` are given, the command
stops with a usage error because nothing would be copied.

The page reads `models/models.json` to find the model folder and its type. The
command writes this file last. Old model folders in your output folder are not
deleted. The command names each one in its output, and you can delete it
yourself.

`models.json` keeps the fields `whisper`, `vad` and `kokoro` for earlier pages.
It also has `stt` and `tts`, which list the chosen models in command order.
Each entry has its `runtime`, `languages` and a `files` map of
`{ path, sha256 }`. When the command copies the `tinyasr` engine, it writes
`runtimes.tinyasr` with the engine path and hash.

### Options and environment variables

An option wins over its environment variable.

| Option | Environment variable | Default | Meaning |
|---|---|---|---|
| `--stt <list>` | — | `whisper-base.en` | One or more speech model ids from `list-models`, separated by commas, or `none`. |
| `--tts <list>` | — | `kitten-nano-en` | One or more voice model ids from `list-models`, separated by commas, or `none`. |
| `--runtime <name>` | — | — | The runtime of an own model: `transformers`, `tinyasr`, `kokoro`, `kitten` or `pocket`. Required with an own model. |
| `--languages <a,b>` | — | — | Language codes of an own model, each 2 or 3 lowercase letters, separated by commas. Required with an own model. |
| `--whisper <model>` | `WEB_AGENT_WHISPER_MODEL` | `whisper-base.en` | The model to copy. See "Choose a model" below. Cannot be combined with `--stt`. |
| `--whisper-dtype <type>` | — | `q8` | The ONNX type. Also `fp32`, `fp16`, `int8`, `uint8`, `q4` and `q4f16`. |
| `--kokoro <model>` | `WEB_AGENT_KOKORO_MODEL` | `kokoro-v1.0` | Copies this Kokoro model instead of the default voice. See "Choose a Kokoro model" below. Cannot be combined with `--tts`. |
| `--kokoro-dtype <type>` | — | `fp32` | The Kokoro ONNX type. `kokoro-v1.0` supports `fp32` only; use `kokoro-82m-v1.0` for `fp16`, `q8`, `q4` and `q4f16`. |
| `--kokoro-voices <list>` | — | `af_heart` | A comma-separated list of English voices (`af_`, `am_`, `bf_`, `bm_`). |
| `--no-kokoro` | `WEB_AGENT_KOKORO=0` | — | Accepted for older scripts. It changes nothing when Kokoro was not asked for. `WEB_AGENT_KOKORO=0` copies no voice model by default. Do not combine `--no-kokoro` with another `--kokoro...` option. |
| `--models <dir>` | `WEB_AGENT_MODELS_DIR` | — | Take every model from this folder. Never use the network. |
| `--offline` | `WEB_AGENT_OFFLINE=1` or `HF_HUB_OFFLINE=1` | — | Use the cache only. Never use the network. |
| — | `WEB_AGENT_CACHE_DIR` | `.cache/web-agent/models` under your home folder | The cache folder. |
| — | `HF_ENDPOINT` | `https://huggingface.co` | A Hugging Face mirror. |
| — | `HF_TOKEN` | — | A token for a private or gated model. The command sends it only to the Hugging Face address. |

`--whisper`, `--whisper-dtype`, `--kokoro`, `--kokoro-dtype`, `--kokoro-voices` and
`--no-kokoro` still work. `--kokoro` and `--kokoro-voices` choose a Kokoro
model; they do not choose the default voice. You cannot combine `--whisper`
with `--stt`, or `--kokoro...` and `--no-kokoro` with `--tts`. The command stops
with a usage error.

### List the models

Run the command with no folder to see every model id:

```bash
npx web-agent-whisper list-models
```

The table lists the id, kind (`stt` or `tts`), runtime, languages, size and
licence. Sizes use decimal units: 1 MB is 1,000,000 bytes. Add `--json` to
print the same rows as JSON. Kokoro and Kitten also need the package
`kokoro-js`, which contains eSpeak NG (GPL-3.0).

### Choose speech and voice models

`--stt` takes speech model ids and `--tts` takes voice model ids, separated by
commas. The command copies them in the order you give. Use `none` to copy none
of that kind.

```bash
npx web-agent-whisper copy-assets ./dist/web-agent-whisper --stt whisper-base.en,tinyasr-vi --tts kitten-nano-en,pocket-vi
```

For an own model, pass a local folder to `--stt` or `--tts`. For `tinyasr` you
can also pass a `.tzf.gz` file or an `https://` link. For `transformers` and
`kokoro` you can also pass a Hugging Face repository as `<owner>/<name>` or
`<owner>/<name>@<ref>`. Also pass `--runtime` and `--languages`:

```bash
npx web-agent-whisper copy-assets ./dist/web-agent-whisper --stt ./my-whisper --runtime transformers --languages en,fr
```

The runtime is one of `transformers`, `tinyasr`, `kokoro`, `kitten` or `pocket`.
A runtime belongs to one kind: `transformers` and `tinyasr` are for `--stt`
models, and `kokoro`, `kitten` and `pocket` are for `--tts` models. The command
stops with a usage error when the runtime does not match the option.

You can pass one own model per run, with `--stt` or with `--tts`, but not both,
because one `--runtime` and one `--languages` apply to the run. The command stops
when two models have the same id, or when a `kitten` or `pocket` folder holds
more than one `.onnx` file. The command does not check hashes for an own model,
and prints `local model, hashes not checked`.

### Choose a model

`--whisper` accepts three kinds of value:

1. A short name from the manifest: `whisper-base.en` or `whisper-tiny.en`. The
   version is pinned, and every size and sha256 hash is in the manifest.
2. Any Hugging Face repository in the Transformers.js ONNX layout:
   `<owner>/<name>` or `<owner>/<name>@<branch, tag or commit>`, for example
   `onnx-community/whisper-small.en`. The command prints the commit it used, so
   you can pin it with `@<commit>` later.
3. A local folder. The value must start with `/`, `./`, `../` or a drive letter.
   The command checks that the required files exist, but it does not check their
   hashes. It prints `local model, hashes not checked`.

For a local model folder, the command looks for the Silero file in this order:
`<folder>/silero-vad/silero_vad_v5.onnx`,
`<folder>/../silero-vad/silero_vad_v5.onnx`, the cache, then a download. In
offline mode it does not download.

### Choose a Kokoro model

`--kokoro` accepts three kinds of value:

1. A short name from the manifest: `kokoro-v1.0` (`fp32` only) or
   `kokoro-82m-v1.0` (all types). Each one is pinned, and every size and sha256
   hash is in the manifest.
2. Any Hugging Face repository in the Kokoro ONNX layout: `<owner>/<name>` or
   `<owner>/<name>@<branch, tag or commit>`. The command needs
   `onnx/model<suffix>.onnx` and the three files `config.json`,
   `tokenizer.json` and `tokenizer_config.json`.
3. A local folder. The value must start with `/`, `./`, `../` or a drive letter.
   The folder must contain the three JSON files and `onnx/model<suffix>.onnx`,
   or a single `*.onnx` file directly in the folder. The command checks that
   the required files exist, but it does not check their hashes. It prints
   `local model, hashes not checked`.

Kokoro uses English voices only. A voice name starts with `af_`, `am_`, `bf_`
or `bm_` and continues with lowercase letters, for example `af_heart` or
`bm_george`. `kokoro-js` 1.2.1 contains all 28 English voices, so a voice from
`kokoro-js` needs no download. When a voice file is in the model folder or the
repository, the command copies that file instead. The command stops when it
cannot find a voice.

`models.json` stores the sha256 hash of the copied model file. The page uses
that hash as the model version.

A command that does not ask for Kokoro makes no Kokoro request, copies no Kokoro
file, and writes no `kokoro` field in `models.json`. To copy no voice model at
all, pass `--tts none` (or set `WEB_AGENT_KOKORO=0`). A `--kokoro...` option on
the command line wins over `WEB_AGENT_KOKORO=0`.

### Copy a folder for a machine with no network

On a machine with a network, fill a folder:

```bash
npx web-agent-whisper download-models ./models-pack --whisper whisper-base.en
```

Carry the folder to the other machine, then run:

```bash
npx web-agent-whisper copy-assets ./dist/web-agent-whisper --models ./models-pack
```

`download-models` accepts the same model options and `--offline`. Use
`--offline` to pack a folder from an existing cache. It does not accept
`--models`.

An `index.json` in a `--models` folder lists the models it holds in `stt` and
`tts`, each with its runtime, languages and file hashes. A folder made by an
earlier version, which has only `models`, `vad` and `kokoro`, still works.

`--models` checks the size and sha256 hash of a pinned model. For any other
model, it checks only that the required files exist and says so.

A `--models` folder must contain the files of every model the run copies. With
the default voice that is `kitten-nano-en/`. The Kokoro files in
`<dir>/kokoro-v1.0/` are needed only when the run asks for Kokoro with
`--tts kokoro-v1.0` or `--kokoro`. When they are missing, the command stops,
and the message ends with "Add the Kokoro files, or pass --no-kokoro."

The folder has this layout:

```text
models-pack/
  index.json
  whisper-base.en/
    config.json
    generation_config.json
    preprocessor_config.json
    tokenizer.json
    tokenizer_config.json
    vocab.json
    merges.txt
    added_tokens.json
    normalizer.json
    special_tokens_map.json
    onnx/
      encoder_model_quantized.onnx
      decoder_model_merged_quantized.onnx
  silero-vad/
    silero_vad_v5.onnx
  kitten-nano-en/
    kitten_tts_2_nano_en.onnx
    voices_en.npz
    tokenizer.json
    tokenizer_config.json
  kokoro-v1.0/
    kokoro-v1.0.onnx
    config.json
    tokenizer.json
    tokenizer_config.json
    # voices/<voice>.bin only when the voice is not in kokoro-js
```

`kokoro-js` 1.2.1 contains all 28 English voices, so a voice file is only
required under `--models <dir>` when it is not in `kokoro-js`.

## 3. Set the response headers

Add these two response headers to your web server:

```text
Cross-Origin-Opener-Policy: same-origin
Cross-Origin-Embedder-Policy: require-corp
```

Send them with every response: the page, the JavaScript files, the worker files
and the frame pages.

The browser gives the speech models more threads only when the page is
cross-origin isolated. A page is cross-origin isolated when both headers are on
the page and on every file it loads. Without the headers speech still works,
but Whisper and Kokoro use one thread. The headers are required for normal
speed, not required to work.

A page with `Cross-Origin-Embedder-Policy: require-corp` refuses a worker file
that does not have the same header. If only the page has the headers,
`crossOriginIsolated` is `true` but the workers do not start, and the user sees
"Speech model failed to load."

Copy the example for your server.

### Express

```js
app.use((req, res, next) => {
  res.setHeader("Cross-Origin-Opener-Policy", "same-origin");
  res.setHeader("Cross-Origin-Embedder-Policy", "require-corp");
  next();
});
```

Add this before your routes and your `express.static` call.

### nginx

```nginx
server {
    listen 443 ssl;
    server_name example.com;
    root /var/www/example;

    add_header Cross-Origin-Opener-Policy "same-origin" always;
    add_header Cross-Origin-Embedder-Policy "require-corp" always;
}
```

`always` sends the headers on every response, including a redirect and a 404.

### Caddy

```caddyfile
example.com {
  root * ./dist
  file_server
  header {
    Cross-Origin-Opener-Policy "same-origin"
    Cross-Origin-Embedder-Policy "require-corp"
  }
}
```

### webpack development server

```js
devServer: {
  headers: {
    "Cross-Origin-Opener-Policy": "same-origin",
    "Cross-Origin-Embedder-Policy": "require-corp",
  },
}
```

### Check the headers

1. Open the page in the browser. In the browser console, type
   `crossOriginIsolated` and press Enter. The result is `true`.
2. Run `curl -I` on the page URL and on one worker file URL. Each response has
   both headers.

```bash
curl -I https://example.com/
curl -I https://example.com/main.js
```

### What the headers can block

`Cross-Origin-Embedder-Policy: require-corp` blocks a file from another origin
when that server does not allow it. A file from another origin loads only when
its server sends `Cross-Origin-Resource-Policy: cross-origin`, or when the page
requests it with `crossorigin` and the server allows your origin with
`Access-Control-Allow-Origin`. A frame from another origin must send the same
headers.

`Cross-Origin-Opener-Policy: same-origin` also separates your page from windows
it opens or that open it. A sign-in popup that sends its result back through
`window.opener` or `window.postMessage` stops working. Send the user to the
sign-in page in the same tab instead, or use a server-side redirect.

Check the page after you add the headers. Third-party images, scripts, frames and
sign-in popups are the usual breakage.

### Measured times

| Test | No headers, one thread | Both headers on every response, four threads |
|---|---|---|
| Whisper, time to the first text in Live mode | 14.0 s | 7.3 s |
| Whisper, first start after the page opens | 14.7 to 18.0 s | 10.1 to 12.5 s |
| Kokoro, time to the first sound, with a cold model | 19.8 s | 12.9 s |
| Kokoro, pause between two sentences | 6.0 to 6.3 s | 1.7 to 2.7 s |

With both headers on the page only, `crossOriginIsolated` is `true` but the
workers do not start: "Speech model failed to load." appears instead of a time.

The times were measured on a Linux computer with 12 CPU threads and no graphics
card, in Chrome, with `whisper-base.en` of type `q8` and `kokoro-v1.0` of type
`fp32`. The Whisper test pressed the Live button after the models were loaded
and measured the time until the first text appeared in the input box; the first
piece of speech ends about 5 seconds after the press. The Kokoro test measured
the time from the `say` call to the first sound. Slower computers need longer.

With both headers on the page and on every file, Whisper uses up to 4 threads,
or half of the CPU threads rounded up when that is less. Kokoro uses the same
rule.

## 4. Add the microphone button

```ts
import { whisperDictation } from "@cuatoi/web-agent-whisper";

panel.attachmentProviders = [whisperDictation({ baseUrl: "/web-agent-whisper/" })];
```

`panel` is an `<agent-chat-panel>` or a `<web-agent-bubble>`. Create one provider
for each panel. `baseUrl` is the URL of the folder from step 2. If your app runs
under a sub-path, use a relative URL such as `"web-agent-whisper/"`.

For a multilingual model, set `language`:

```ts
whisperDictation({ baseUrl: "/web-agent-whisper/", language: "fr" })
```

The default is `"en"`. An English-only model ignores the option and logs one
warning.

The model loads on the first press of the button, not when the page opens. The
user can speak while it loads.

## 5. Add the webpack setting

```js
resolve: { conditionNames: ["onnxruntime-web-use-extern-wasm", "import", "module", "browser", "default"] }
```

Without this setting dictation still works, but webpack adds an unused 20 MB
`.wasm` file to the build output. The page never loads that file.

## 6. Check the page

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

At build time, `copy-assets` needs the network, a filled cache, a `--models`
folder or a local model folder. It downloads only when a person or a build
script runs the command. `npm install` downloads no model file.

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

## Speed and model choice

Whisper runs in a Web Worker in the browser. The time it needs for one piece of
speech depends on the model, the computer and the number of threads.

| Model | Files on disk | One thread, 3 to 8 s of speech | Four threads, 3 to 8 s of speech |
|---|---|---|---|
| `whisper-tiny.en` | 45 MB | 3.5 to 4.4 s | not measured |
| `whisper-base.en` (default) | 81 MB | 7.2 to 8.7 s | 2.7 to 3.9 s |
| `onnx-community/whisper-small.en` | 253 MB | not measured | not measured |
| `onnx-community/whisper-base` (multilingual) | 81 MB | not measured | not measured |

These times were measured on a Linux server with 12 CPU threads, with Chrome and
`--whisper-dtype q8`. The size is the model folder, without the Silero file
(2.3 MB) and the ONNX Runtime files. The first load of `whisper-base.en` on a cold
page took about 4.3 s on the same computer.

`whisper-base.en` is a good choice for English. `whisper-tiny.en` is faster and
less accurate. The other models in the table use `--whisper`; see "Choose a
model" above. For a multilingual model, also set `language` on the dictation
provider.

### Use more threads

Whisper and Kokoro use one thread by default. The browser gives them more threads
only when the page is cross-origin isolated. Send the two response headers in
[step 3](#3-set-the-response-headers) with every response. That step has the
server examples, the check, what the headers can block and the measured times.

Live mode sends a piece of speech after the pause, so the speed decides when the
text arrives. More threads make it arrive sooner.

## Common problems

| What you see | Cause | What to do |
|---|---|---|
| "Speech model failed to load." | A file under `baseUrl` is missing, or `models.json` is missing or invalid | Open `<baseUrl>models/models.json` in the browser. If it is not found, repeat step 2 and check `baseUrl`. The browser console names the file that is missing. |
| "Speech model failed to load.", and a Content Security Policy error in the console | The policy blocks WebAssembly | Add `'wasm-unsafe-eval'` to `script-src`. |
| The button is disabled, with the tooltip "Dictation needs an HTTPS page" | The page is on plain HTTP | Use HTTPS or `localhost`. |
| "Microphone access is blocked." | The user or a browser policy refused access | Allow the microphone in the browser's site settings, then press the button again. |
| `copy-assets` lists missing files in the cache | The machine is offline or the cache is empty | Run `download-models` on a machine with a network and pass its folder with `--models`. |
| `copy-assets` cannot write to the cache folder | The cache folder is not writable | Set `WEB_AGENT_CACHE_DIR` to a folder you can write. |
| Names, amounts or currencies are wrong | The model is small or does not match the language | Use a larger model with `--whisper`, for example `onnx-community/whisper-small.en`. Ask the user to check the text before they send it. |

### The Kitten voice

The default voice is Kitten TTS 2 nano, English only. The `kitten-nano-en` entry
copies three files of the model and the two tokenizer files of Kokoro (3.6 kB;
Kitten speaks Kokoro's phoneme tokens). It has ten voices: `eleanor`, `martha`,
`serena` (the default), `iris`, `grace`, `edith`, `otis`, `vincent`, `max` and
`danny`. Choose one with the `voices` option of `agentVoice()`; see
[Agent voice](./agent-voice.md).

Kitten runs in its own worker at `@cuatoi/web-agent-whisper/kitten` and needs
`kokoro-js` 1.2.1 for its text rules and tokenizer, as Kokoro does. A page that
does not import `/kitten` has no Kitten code. Its files are kept in the browser
cache `web-agent-whisper-kitten`, one copy of each file.
