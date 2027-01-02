---
title: Languages and models
---

# Languages and models

Dictation, the agent voice and Live work in English, Chinese and Vietnamese with
three small engines:

- **TinyASR** listens in all three languages.
- **Kitten TTS 2 nano** speaks English.
- **Pocket Voices** speak Vietnamese and Chinese.

All three run in the browser, on one thread, with files from your own web server.
This page shows you how to set them up, how to choose models, and what each model
needs.

## Listen and speak in Vietnamese in a new webpack project

Follow these steps in an empty folder. They need Node.js 20 or later.

1. Install the packages, webpack and the command-line tool of webpack:

   ```bash
   npm init -y
   npm install --ignore-scripts @cuatoi/web-agent-core @cuatoi/web-agent-lit @cuatoi/web-agent-whisper lit-html webpack webpack-cli
   ```

   `--ignore-scripts` stops install scripts that can download files. See
   [Networks with no internet access](./dictation-setup.md#networks-with-no-internet-access).

2. Copy the Vietnamese speech model, the Vietnamese voice and the engine files to
   the build folder:

   ```bash
   npx web-agent-whisper copy-assets dist/web-agent-whisper --stt tinyasr-vi --tts pocket-vi
   ```

   The command copies 9 files, about 66 MB.

3. Write `src/index.mjs`. Use the `.mjs` file extension: `npm init` writes
   `"type": "commonjs"` into `package.json`, and webpack then reads a `.js` file
   with `import` lines as an error.

   ```js
   import "@cuatoi/web-agent-lit";
   import { agentVoice, liveMode, whisperDictation } from "@cuatoi/web-agent-whisper";
   import { tinyasrRuntime } from "@cuatoi/web-agent-whisper/tinyasr";
   import { pocketRuntime } from "@cuatoi/web-agent-whisper/pocket";

   const dictation = whisperDictation({ baseUrl: "web-agent-whisper/", runtimes: [tinyasrRuntime()] });
   const voice = agentVoice({ baseUrl: "web-agent-whisper/", runtimes: [pocketRuntime()] });

   const panel = document.createElement("agent-chat-panel");
   panel.attachmentProviders = [dictation, voice.toggle, liveMode({ dictation, voice })];
   panel.toolProviders = [voice.toolProvider]; // the say tool
   // Connect your model here, for example panel.type, panel.path and panel.model.
   document.body.appendChild(panel);
   ```

4. Write `webpack.config.js`:

   ```js
   const path = require("path");
   module.exports = {
     mode: "production",
     entry: "./src/index.mjs",
     output: { path: path.resolve(__dirname, "dist"), filename: "main.js", publicPath: "" },
     resolve: { conditionNames: ["onnxruntime-web-use-extern-wasm", "import", "module", "browser", "default"] },
   };
   ```

   The `conditionNames` line keeps an unused 20 MB `.wasm` file out of the build.

5. Write `dist/index.html`:

   ```html
   <!doctype html>
   <html lang="vi">
     <head><meta charset="utf-8"><title>Vietnamese</title></head>
     <body><script src="main.js"></script></body>
   </html>
   ```

6. Build, and serve the `dist` folder from any web server on `localhost` or on
   HTTPS:

   ```bash
   npx webpack
   ```

7. Open the page. Press the microphone, speak Vietnamese, and press the microphone
   again. The text appears in the chat input. Turn on the speaker. When the agent
   calls the `say` tool, the Vietnamese voice speaks.

The page then loads only these files, all from `web-agent-whisper/`:
`models/models.json`, the Silero file, `runtimes/tinyasr/tinyasr.wasm`,
`models/tinyasr-vi/vi.tzf.gz`, the three files of `models/pocket-vi/`, and the two
files of `ort/`.

### On a computer with no internet access

The packages come from your npm registry. The model files come from a folder that
you fill on a computer with internet access:

1. On the computer with internet access, fill a folder:

   ```bash
   npx web-agent-whisper download-models ./models-pack --stt tinyasr-vi --tts pocket-vi
   ```

   The folder holds 7 files, about 55 MB:

   ```text
   models-pack/
     index.json
     pocket-vi/
       en_lexicon.js
       g2p.js
       tiny-voca-vi-v0.2.3-hnvocos-fp16.onnx
     runtimes/
       tinyasr/
         tinyasr.wasm
     silero-vad/
       silero_vad_v5.onnx
     tinyasr-vi/
       vi.tzf.gz
   ```

2. Carry the folder to the other computer.
3. In step 2 above, use this command instead. It never uses the network:

   ```bash
   npx web-agent-whisper copy-assets dist/web-agent-whisper --stt tinyasr-vi --tts pocket-vi --models ./models-pack --offline
   ```

The `ort/` files come from the installed `onnxruntime-web` package, not from the
folder. For all three languages, pass
`--stt tinyasr-en,tinyasr-zh,tinyasr-vi --tts kitten-nano-en,pocket-zh,pocket-vi`
to both commands.

## All three languages

Pass the three runtimes and the same `languages` list to both providers. The list
gives both menus the same three rows in the same order:

```ts
import { agentVoice, liveMode, whisperDictation } from "@cuatoi/web-agent-whisper";
import { tinyasrRuntime } from "@cuatoi/web-agent-whisper/tinyasr";
import { kittenRuntime } from "@cuatoi/web-agent-whisper/kitten";
import { pocketRuntime } from "@cuatoi/web-agent-whisper/pocket";

const languages = ["en", "zh", "vi"];
const dictation = whisperDictation({ baseUrl: "web-agent-whisper/", runtimes: [tinyasrRuntime()], languages, words: ["Catnip Mouse"] });
const voice = agentVoice({ baseUrl: "web-agent-whisper/", runtimes: [kittenRuntime(), pocketRuntime()], languages });
panel.attachmentProviders = [dictation, voice.toggle, liveMode({ dictation, voice })];
panel.toolProviders = [voice.toolProvider];
```

```bash
npx web-agent-whisper copy-assets ./dist/web-agent-whisper --stt tinyasr-en,tinyasr-zh,tinyasr-vi --tts kitten-nano-en,pocket-zh,pocket-vi
npm install kokoro-js@1.2.1
```

Kitten needs the package `kokoro-js`. TinyASR and Pocket Voices need no extra
package.

Without `languages`, the microphone also offers Russian and Ukrainian, because the
English TinyASR model knows them too.

Both sites of this repository, cat-store and the docs site, use this setup.

## The models

`npx web-agent-whisper list-models` prints the full list. These are the models for
English, Chinese and Vietnamese:

| Model | Kind | Runtime | Languages | Size | Licence |
|---|---|---|---|---|---|
| `tinyasr-en` | speech | `tinyasr` | en, ru, uk | 33.4 MB | Apache-2.0 |
| `tinyasr-zh` | speech | `tinyasr` | zh | 37.2 MB | Apache-2.0 |
| `tinyasr-vi` | speech | `tinyasr` | vi | 36.8 MB | Apache-2.0 |
| `whisper-base.en` | speech | `transformers` | en | 81.1 MB | MIT (weights), Apache-2.0 (ONNX export) |
| `whisper-tiny.en` | speech | `transformers` | en | 45.1 MB | MIT (weights), Apache-2.0 (ONNX export) |
| `kitten-nano-en` | voice | `kitten` | en | 22.6 MB | Apache-2.0 |
| `pocket-zh` | voice | `pocket` | zh | 15.4 MB | Apache-2.0; CC BY-SA 4.0 and Unicode data in `g2p.js` |
| `pocket-vi` | voice | `pocket` | vi | 15.1 MB | Apache-2.0; CMUdict licence for `en_lexicon.js` |
| `kokoro-v1.0` | voice | `kokoro` | en | 325.5 MB | Apache-2.0 |

The sizes are the download sizes of the model files. `copy-assets` also copies
Silero (2.3 MB), the TinyASR engine (0.9 MB) and the `ort/` files (about 11 MB).
All six small models for the three languages, with those files, are about 175 MB
on the server. With `whisper-base.en` too, they are about 256 MB.

### How to choose

- **Speech, all three languages:** TinyASR. It needs no response headers.
- **Speech, English only, best text:** Whisper `base.en`. It is slower on one
  thread and faster with the two headers. See
  [Getting started with dictation](./dictation-setup.md#measured-times).
- **Voice, English:** Kitten. It is small and needs no headers. Kokoro sounds more
  natural, but its model is 326 MB and it needs the headers for normal speed.
- **Voice, Vietnamese and Chinese:** Pocket Voices.

The page uses the first model of `models.json` that has the language. The order of
`--stt` and `--tts` decides it. To use Whisper for English and TinyASR for the
other two languages, put `whisper-base.en` first:

```bash
npx web-agent-whisper copy-assets ./dist/web-agent-whisper --stt whisper-base.en,tinyasr-zh,tinyasr-vi
```

Measured waiting time in Live, from the last word to the sent message, with 2 s
of silence in it: TinyASR 2.1 s for 2 s of speech and about 6 s for 10 s;
Whisper with 4 threads 2.9 s and 3.8 s.

## Runtimes and their packages

A model runs only when the page passes its runtime. Each runtime has its own
entry, so a page that does not import it has none of its code.

| Runtime | Import | Pass to | Extra package |
|---|---|---|---|
| Whisper (`transformers`) | always there | `whisperDictation()` | none |
| TinyASR (`tinyasr`) | `tinyasrRuntime` from `@cuatoi/web-agent-whisper/tinyasr` | `whisperDictation({ runtimes })` | none |
| Kitten (`kitten`) | `kittenRuntime` from `@cuatoi/web-agent-whisper/kitten` | `agentVoice({ runtimes })` | `npm install kokoro-js@1.2.1` |
| Pocket Voices (`pocket`) | `pocketRuntime` from `@cuatoi/web-agent-whisper/pocket` | `agentVoice({ runtimes })` | none |
| Kokoro (`kokoro`) | `kokoroRuntime` from `@cuatoi/web-agent-whisper/kokoro` | `agentVoice({ runtimes })` | `npm install kokoro-js@1.2.1` |

A model in `models.json` without its runtime on the page gives one console
warning that names the runtime.

## How the language is chosen

The page reads `models.json` once, when the chat panel shows the microphone.

- **The languages** are those of the models whose runtime the page has, in the
  order of `models.json`, each once.
- **The language of a chat** is the user's choice in that chat. Without a choice,
  it is the `language` option, then the document language, then the first
  language.
- **The badge** on the microphone shows the language: `EN`, `VI`, `CN` for
  Chinese, or the code in capital letters. A screen reader reads the name of the
  language.
- **The menu** opens with a right-click on the microphone, the Menu key,
  Shift+F10, or a long press on a touch screen. It lists each language with its
  name in that language, for example "Tiếng Việt" and "中文", and a check mark on
  the current one.
- With fewer than two languages, there is no badge and no menu.

To offer only some languages, pass `languages`, for example
`whisperDictation({ languages: ["en", "zh", "vi"] })`. The menu then has only these
languages, in this order, as far as a model with a runtime has them. Codes match like
`language`. A code that no model of `models.json` has gives one console warning that
names it. When no code matches, every language is offered. With one language left,
there is no badge and no menu.

The choice is saved with the chat, in the session metadata under
`preferences["speech.language"]`. It survives a reload. Another chat has its own
language.

A new choice loads its model at the next recording or the next Live start. The old
model is freed when the new one has loaded. While the microphone records or
transcribes, it offers no menu. While Live is on, neither the microphone nor the
speaker offers its language menu.

The speaker has its own language menu. The agent writes and speaks in the
language the user chose there. The microphone and the speaker can have different
languages in one chat. See [Agent voice](./agent-voice.md#voice-languages) for the
speaker menu, the `voice.language` preference and the preferred-language hidden
text.

The Live button has no badge and no menu. Live reads the microphone's language
and the speaker's language when it starts. To change one, end Live, choose on the
microphone or the speaker, and start Live again.

`zh` is simplified Chinese. Set `language: "zh-Hant"` for traditional Chinese.

## Words

`words` lists terms that TinyASR should prefer, for example product names.
TinyASR uses the first 20 and logs one console warning when you pass more.
Whisper ignores `words`.

Choose the words with a small test. Speak 10 sentences of your app, look at what
TinyASR writes without `words`, and add only the terms it writes wrong. A test
with 10 sentences of a shop, spoken by a synthetic voice, gave these results:

| `words` | Product names right | Amounts right |
|---|---|---|
| none | 13 of 16 | 6 of 8 |
| `dollars`, `cents` | 13 of 16 | 0 of 8 as `$` amounts |
| the 3 names heard wrong | 15 of 16 | 6 of 8 |

- **Leave currency words out.** Without them, TinyASR writes "four dollars forty
  nine" as `$4.49`. With `dollars` and `cents` in the list, it wrote `$4 dollars
  nine`.
- **Leave out names that TinyASR already writes right.** In a second test, with
  package names in the list, "web agent whisper" was written as another package
  name.
- **A similar phrase can turn into one of the terms.**

## Sizes and memory

The browser loads only the models of the languages in use, and nothing before the
first use. Opening a page reads no model file; `models.json` is read when the
chat panel shows the microphone.

Memory of the tab (Chrome, resident memory of the tab process, with its workers),
measured on a test page with one language in use:

| Language in use | Page idle | After dictation | After dictation and voice |
|---|---|---|---|
| English: TinyASR and Kitten | 309 MB | 506 MB | 716 MB |
| Chinese: TinyASR and Pocket | 309 MB | 542 MB | 714 MB |
| Vietnamese: TinyASR and Pocket | 309 MB | 439 MB | 599 MB |

For comparison, the Kokoro voice alone used 1.3 GB.

The browser keeps the files in its cache storage, one copy of each file:
`web-agent-whisper-tinyasr`, `web-agent-whisper-kitten` and
`web-agent-whisper-pocket`. A second visit downloads 0 bytes. A new sha256 in
`models.json` loads the new file.

## Response headers and security policy

TinyASR, Kitten and Pocket Voices run on one thread. They need no
`Cross-Origin-Opener-Policy` or `Cross-Origin-Embedder-Policy` header. Whisper
and Kokoro also work without them, but the headers give them more threads. See
[Set the response headers](./dictation-setup.md#3-set-the-response-headers).

If your page sends a Content Security Policy, it must allow WebAssembly and
workers from your own origin:

```text
default-src 'self'; script-src 'self' 'wasm-unsafe-eval'; worker-src 'self'; connect-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:
```

With this policy, a test page listened and spoke in all three languages.

Serve `.mjs` files as `text/javascript` and `.wasm` files as `application/wasm`.

## Known limits

- **Foreign names are often heard wrong**, for example names of places in a
  Vietnamese sentence. `words` helps only for the terms in the list.
- **The Chinese voice spells English words letter by letter.** No native speaker
  has checked the Chinese voice yet.
- **Kitten speaks English only.** Vietnamese and Chinese need Pocket Voices.
- **The file check needs a secure context.** The workers check the sha256 of each
  model file only when the page is served over HTTPS or from `localhost`, because the
  browser offers `crypto.subtle` only there. On a page served over plain HTTP from
  another address, they skip the check and load the files without it.
- **Phones are not supported.** The smallest supported screen is 768 px wide.

## Licences

Each model has its own licence; see the table in [The models](#the-models).

- **`pocket-zh`:** the word tables in `g2p.js` are under CC BY-SA 4.0 and contain
  Unicode data. If you serve the file, give the attribution that `NOTICE` in this
  package names.
- **`pocket-vi`:** `en_lexicon.js` is under the CMUdict licence.
- **Kitten and Kokoro:** `kokoro-js` contains eSpeak NG, under the GNU General
  Public License, version 3. See [Agent voice](./agent-voice.md#licence).

## Your own models

`copy-assets` copies a model of your own from a local folder. Pass the folder to
`--stt` or `--tts`, with `--runtime` and `--languages`:

```bash
npx web-agent-whisper copy-assets ./dist/web-agent-whisper --stt ./my-tinyasr-model --runtime tinyasr --languages th
```

See [Choose speech and voice models](./dictation-setup.md#choose-speech-and-voice-models)
for every form the command accepts.

## Console messages

| Message | Cause | What to do |
|---|---|---|
| `models.json has speech models for the runtime "tinyasr" (vi, zh), but whisperDictation() has no such runtime` | The models are copied, but the page does not pass `tinyasrRuntime()` | Add the import and `runtimes: [tinyasrRuntime()]`. |
| `models.json has no runtimes.tinyasr; run web-agent-whisper copy-assets` | The engine file is not in `models.json` | Run `copy-assets` again with the TinyASR models. |
| `words: 25 words given; TinyASR uses only the first 20.` | `words` has more than 20 terms | Pass at most 20. |

A TinyASR load failure shows the same "Speech model failed to load." message as
Whisper, with **Retry**. When the engine hears no words, dictation shows "No speech
heard." and Live goes on listening.

## Your own speech engine

A runtime runs the models of one `runtime` value of `models.json`. Pass your own
in `runtimes`:

```ts
import type { RuntimeContext, SttEngine, SttModel, SttRuntime } from "@cuatoi/web-agent-whisper";

const myRuntime: SttRuntime = {
  id: "my-engine", // the runtime value of the models it runs
  createEngine(model: SttModel, ctx: RuntimeContext): SttEngine {
    return {
      async load(onPercent) { onPercent(100); },
      async transcribe(audio) { return ""; }, // mono 16 kHz samples in, text out
      dispose() {},
    };
  },
};
```

- `SttModel` is one entry of the `stt` list: `id`, `runtime`, `dir`, `languages`,
  `files` and `options`.
- `RuntimeContext` holds `modelUrl` (the folder of `models.json`), `runtimeUrl`
  and `runtimeSha256` (the engine file of `runtimes` in `models.json`), `vadUrl`
  (the Silero file), `language` and `words`. Every address is absolute.
- `SttEngine.load` rejects on a failure; the next use calls it again.
  `transcribe` returns `""` when nothing was said.

For your own voice engine, see
[Agent voice](./agent-voice.md#your-own-voice-engine).
