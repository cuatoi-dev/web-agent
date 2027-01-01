---
title: Agent voice
---

# Agent voice

`agentVoice()` gives the agent a voice. The model calls the `say` tool to speak a
short update, and the user turns the voice on and off with a speaker button in
the composer.

The voice is the Kokoro model, which runs in a Web Worker in the page. Kokoro
needs `kokoroRuntime()` from `@cuatoi/web-agent-whisper/kokoro` and the package
`kokoro-js` (`npm install kokoro-js@1.2.1`). The browser's own speech engine (the
system voice) speaks without them, when Kokoro cannot load, or when you set
`kokoro: false`.

## Add the voice to a chat panel

```ts
import { agentVoice } from "@cuatoi/web-agent-whisper";
import { kokoroRuntime } from "@cuatoi/web-agent-whisper/kokoro";

const voice = agentVoice({ defaultOn: false, runtimes: [kokoroRuntime()] });
panel.attachmentProviders = [voice.toggle];
panel.tools = [voice.sayTool];
```

Copy the model files to your web server first. See
[Getting started with dictation](./dictation-setup.md), steps 2 and 3.
`copy-assets` copies the Kokoro files by default.

`agentVoice(options)` returns an `AgentVoice`: `toggle` is an attachment provider
that draws the speaker button, and `sayTool` is the tool the model calls.
`isOn(sessionId)` tells whether the voice is on in a chat, and
`setOn(sessionId, on)` turns it on or off. Turning it off stops the speech in
that chat, as the button does. All parts share one state.

The voice state is saved per chat in the session metadata, under
`preferences["agent-voice.on"]`. It survives a reload, and your own session store
receives it. A chat with no saved state uses `defaultOn`. `setOn()` saves the
state too. For a chat that is not open, it is saved when that chat opens. Live
does not change the saved state. The panel tells the provider the active chat id
through `AttachmentProvider.onSessionChange`. In a UI that does not call
`attachPreferences`, the state stays in memory until the page reloads.

When the session closes, the panel calls `toggle.dispose()`. It stops the
sentence that is speaking, and that `say` call returns `Stopped.`. It does not
stop the Kokoro worker or remove the model from memory; they stay until the page
closes.

## Options

| Option | Default | Meaning |
|---|---|---|
| `defaultOn` | `false` | State of a chat where nobody chose on or off yet. `true` loads nothing when the page opens. |
| `kokoro` | `true` | `false` uses the system voice only. `true` or `{ baseUrl?, modelUrl?, wasmUrl?, voice? }` speaks with Kokoro, when `runtimes` holds `kokoroRuntime()`. |
| `runtimes` | none | Voice engines. `[kokoroRuntime()]` from `@cuatoi/web-agent-whisper/kokoro` adds Kokoro. Without it, the system voice speaks. |
| `lang` | the document language, then `"en-US"` | Language tag used to pick a system voice, for example `"en-US"`. System voice only. |
| `voice` | none | Exact system voice name. An unknown name logs one warning and falls back to the language. System voice only. |
| `rate` | `1` | Speech rate for every utterance. Also the Kokoro speed. |
| `pitch` | `1` | Speech pitch for every utterance of the system voice. |
| `maxChars` | `500` | Longest text the `say` tool speaks, in characters. |
| `sentenceTimeoutMs` | `15000` | Base limit for one sentence of the system voice. The limit grows by 150 ms per character, divided by `rate`. |
| `labels` | English strings | Replaces any of the button strings. |
| `onError` | none | Called with `{ code, message }` for a speech failure, a sentence timeout, or a Kokoro model that could not load. |

## The Kokoro voice

Kokoro is the default. Opening a page or a chat loads nothing, also when the
voice is on there. The page starts one worker and loads the model from your
server when the user turns the voice on, when Live starts, or when the agent
first speaks, whichever comes first. The speaker button shows a thin
progress ring and the load percent while the model loads. When the load
finishes, the button shows `volume_up` and the agent speaks with Kokoro.

- **One worker per page.** Two chat panels with the same folders on one page
  share the worker and the model. The model loads once.
- **Size.** The model file is about 326 MB. In the browser the model can use up
  to 1.6 GB of memory.
- **The first load takes longer.** After the load, the model stays in memory
  until the page closes. The first sentence of a new page takes longer than the
  later sentences.
- **The browser caches the model file.** The page stores the model in the Cache
  API under the name `web-agent-whisper-kokoro`. A second page load reads the
  file from the cache and downloads 0 bytes. When the `sha256` in `models.json`
  changes, the page loads the new file and removes the old one.

### Turn Kokoro on and off

Kokoro needs `runtimes: [kokoroRuntime()]`. Without it, no Kokoro file is
requested and the system voice speaks. When `models.json` has a Kokoro voice, one
console warning names the import and the `npm install kokoro-js@1.2.1` command.

With `kokoroRuntime()`, Kokoro is on unless you set `kokoro: false`:

```ts
agentVoice({ kokoro: false }); // the system voice only, no Kokoro file is requested
```

An object sets the folders or the voice:

```ts
agentVoice({
  kokoro: {
    baseUrl: "/web-agent-whisper/", // holds models/ and ort/
    modelUrl: "/web-agent-whisper/models/", // overrides only the model folder
    wasmUrl: "/web-agent-whisper/ort/", // overrides only the ONNX Runtime folder
    voice: "af_heart",
  },
});
```

If your app runs under a sub-path, use a relative URL such as
`"web-agent-whisper/"`, as in `whisperDictation()`.

The speaker button turns the voice on and off for the current chat. Turning the
voice off while the agent speaks stops the sound at once.

### When Kokoro cannot load

| What happens | What the user sees | What speaks |
|---|---|---|
| A model file or a voice file is missing or damaged | One console warning and one `onError("voice-load")`; the button shows the voice on | The system voice |
| `models.json` has no `kokoro` field | The same warning and error | The system voice |
| The browser cannot run the model | The same warning and error | The system voice |
| No download progress for 60 seconds, or the model is not ready 120 seconds after the last byte | The same warning and error | The system voice |
| Kokoro failed, and the computer has no system voice | `say` returns `Speech is not available on this computer.` | Nothing |

After a load failure, the voice stays in the failed state. Turn the voice off
and on again to start a new attempt. When the files are back, the new attempt
loads Kokoro.

The console warning gives the cause, names the `copy-assets` command, and names
`kokoro: false`. A host that updates the package and keeps an older `models.json`
(one with no `kokoro` field) gets the system voice, one `onError("voice-load")`,
and one console warning.

### Choose the Kokoro model and voice

`copy-assets` accepts two Kokoro models:

| Name | Type | Size |
|---|---|---|
| `kokoro-v1.0` (default) | `fp32` | 326 MB |
| `kokoro-82m-v1.0` | `fp32` | 326 MB |
| `kokoro-82m-v1.0` | `fp16` | 163 MB |
| `kokoro-82m-v1.0` | `q8` | 92 MB |
| `kokoro-82m-v1.0` | `q4` | 305 MB |
| `kokoro-82m-v1.0` | `q4f16` | 155 MB |

`kokoro-v1.0` has one model file, `kokoro-v1.0.onnx`. `kokoro-82m-v1.0` has a
model file for each type in its `onnx/` folder.

```bash
npx web-agent-whisper copy-assets ./dist/web-agent-whisper --kokoro kokoro-82m-v1.0 --kokoro-dtype q8
```

`--kokoro-dtype` chooses the type. The default is `fp32`.

`--kokoro-voices` takes a comma-separated list of English voice names, for
example `--kokoro-voices af_heart,af_bella`. The default is `af_heart`. A voice
name starts with `af_`, `am_`, `bf_` or `bm_`. `kokoro-js` 1.2.1 contains the 28
English voices, so a voice from `kokoro-js` needs no download.

Use `--no-kokoro` to copy no Kokoro file. The command writes no `kokoro` field in
`models.json`, and the page then uses the system voice.

With `--models <dir>`, the folder holds the Kokoro files here:

```text
models-pack/
  index.json
  kokoro-v1.0/
    kokoro-v1.0.onnx
    config.json
    tokenizer.json
    tokenizer_config.json
    # voices/<voice>.bin only when the voice is not in kokoro-js
```

### All files come from your own web server

The Kokoro worker requests only files from your own web server: the tokenizer
files, the voice files, the model file and the ONNX Runtime files. A request to
another host is refused. `kokoro-js` has a fixed address on Hugging Face for its
voice files; the worker sends that address to your model folder instead, so no
request leaves your server.

The files are:

- `models/models.json` with a `kokoro` entry (`dir`, `file`, `sha256`, `voices`)
- the model file (`<dir>/<file>`)
- the voice files (`<dir>/voices/<name>.bin`)
- `<dir>/tokenizer.json`, `<dir>/tokenizer_config.json` and `<dir>/config.json`
- the `ort/` folder (`ort-wasm-simd-threaded.mjs` and `ort-wasm-simd-threaded.wasm`)

### Response headers

Add the two response headers in
[Getting started with dictation](./dictation-setup.md#3-set-the-response-headers),
step 3, so the page is cross-origin isolated and the model can use more than one
thread. On a Linux computer with 12 CPU threads, with the headers on the page and
on every file, the first sound came 12.9 s after the `say` call with a cold
model. Without the headers it came after 19.8 s, and the pauses between
sentences were 6.0 to 6.3 s instead of 1.7 to 2.7 s. See that step for the
server examples and the measured times.

## Button states

| State | Icon | Label and tooltip |
|---|---|---|
| Kokoro loading | `volume_up`, thin progress ring | `Turn off agent voice. Loading natural voice: 48%` |
| Voice on | `volume_up` | `Turn off agent voice` |
| Voice off | `volume_off` | `Turn on agent voice` |
| No usable voice | `volume_off`, disabled | `Agent voice is not available on this computer` |

The last row applies only with `kokoro: false`. With Kokoro, the button is never
disabled.

## The `say` tool

`say({ text })` speaks `text` and waits for the sound to end before it returns
`{"spoken":true}`. Two `say` calls at the same time speak one after the other.

With Kokoro, the text is cut into sentences. A sentence longer than 250
characters is cut into pieces at a comma, a semicolon, a colon or a space. The
next piece is made while the current piece plays.

| Result | Meaning |
|---|---|
| `Text must be 1-500 characters.` | The text was empty or longer than `maxChars` (default `500`). Nothing was spoken. |
| `Speech is not available on this computer.` | Kokoro failed and no installed system voice matches the language. |
| `The user turned the agent voice off. Reply in text.` | The voice is off for this chat. |
| `Speech failed: <message>.` | A sentence or a piece failed. `onError` receives `code: "speech-failed"`. |
| `Speech failed: audio is blocked.` | The browser did not start the sound in 5 seconds, because the user has not used the page yet. `onError` receives `code: "speech-failed"`. |
| `Speech timed out.` | One sentence or one piece did not end before its limit. `onError` receives `code: "timeout"`. |
| `Stopped.` | The turn was stopped, or the session was closed, while the tool spoke. |

Every error has `isError: true`. Turning the voice off while the agent is
speaking in this chat stops the Kokoro sound at once. With the system voice, it
calls `speechSynthesis.cancel()`, which also stops speech that the host started
at that moment.

The text is for the model. In the chat, the voice-off result shows as
`<agent> could not speak: the agent voice is off.`, so the user does not see the
instruction "Reply in text.". Other failures show their result text.

After the user presses Stop, core replaces the tool result with
`Tool execution aborted.`, so the model does not see `Stopped.`. The speech still
stops at once.

## Browser limits

- **Linux Chrome needs a flag for the system voice.** Launch Chrome with
  `--enable-speech-dispatcher` and install `speech-dispatcher` with a local
  synthesizer such as `espeak-ng`. Without that flag, `getVoices()` returns no
  local voices. Kokoro needs no flag.
- **One user action is required before speech.** Browsers block sound until the
  user clicks, taps, or presses a key on the page once. With Kokoro, the browser
  does not start the sound before the first user action, and `say` returns
  `Speech failed: audio is blocked.` after 5 seconds.
- **Turning the voice off cancels the system speech.** When the agent is speaking
  in this chat with the system voice, turning the voice off calls
  `speechSynthesis.cancel()`. That call also stops speech that the host started at
  that moment. With Kokoro, turning the voice off stops only the agent's sound.

## Licence

`kokoro-js` uses the `phonemizer` package. `phonemizer` contains eSpeak NG, which
is licensed under the GNU General Public License, version 3 (GPL-3.0).

An app that imports `@cuatoi/web-agent-whisper/kokoro` has this code in its build
output, also when you set `kokoro: false`. The bundler builds the Kokoro worker
and its libraries even when the page never loads them. An app that does not import
`/kokoro` has no `kokoro-js` code. Check the licence before you give the app to
others. See `NOTICE` in the package.

## Exported names

- `agentVoice(options)` returns an `AgentVoice`.
- `AgentVoice` holds `toggle`, `sayTool`, `isOn(sessionId)` and `setOn(sessionId, on)`.
- `AgentVoiceOptions` describes the options.
- `AgentVoiceKokoroOptions` describes the `kokoro` object option.
- `kokoroRuntime()`, from `@cuatoi/web-agent-whisper/kokoro`, returns the Kokoro `VoiceRuntime` for the `runtimes` option. Only its `id`, `"kokoro"`, is public.
- `AgentVoiceLabels` describes the button strings.
- `AgentVoiceErrorInfo` is the object that `onError` receives.
- `AgentVoiceErrorCode` is `"speech-failed"`, `"timeout"`, or `"voice-load"`.
