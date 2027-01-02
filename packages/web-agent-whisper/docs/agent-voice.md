---
title: Agent voice
---

# Agent voice

`agentVoice()` gives the agent a voice. The model calls the `say` tool to speak a
short update, and the user turns the voice on and off with a speaker button in
the composer. The user also chooses the voice language on the speaker, and the
agent writes and speaks in that language.

The default voice is Kitten TTS 2 nano: English, about 23 MB. It needs
`kittenRuntime()` from `@cuatoi/web-agent-whisper/kitten` and the package
`kokoro-js` (`npm install kokoro-js@1.2.1`). Pocket Voices adds Vietnamese and
Mandarin Chinese, about 14 MB per language, with `pocketRuntime()` from
`@cuatoi/web-agent-whisper/pocket` and no extra npm package. Kokoro is the
other voice, for a fast computer: `kokoroRuntime()` from
`@cuatoi/web-agent-whisper/kokoro`. The browser's own speech engine (the system
voice) speaks when no voice runtime is given, or when a voice model cannot load.

## Add the voice to a chat panel

```ts
import { agentVoice } from "@cuatoi/web-agent-whisper";
import { kittenRuntime } from "@cuatoi/web-agent-whisper/kitten";

const voice = agentVoice({ defaultOn: false, runtimes: [kittenRuntime()] });
panel.attachmentProviders = [voice.toggle];
panel.toolProviders = [voice.toolProvider];
```

Copy the model files to your web server first. See
[Getting started with dictation](./dictation-setup.md), steps 2 and 3.
`copy-assets` copies the Kitten voice by default. Add `--tts kokoro-v1.0` to
copy Kokoro instead.

`agentVoice(options)` returns an `AgentVoice`: `toggle` is an attachment provider
that draws the speaker button, `sayTool` is the tool the model calls with no
`model` parameter, and `toolProvider` is the `say` tool with a `model`
parameter when the page has two or more voice models. Pass `toolProvider` in
`SessionConfig.toolProviders` so the schema is ready from the first turn, after
one read of `models.json`. Pass `sayTool` in `panel.tools` instead when the
agent should not choose a voice. Do not pass both: the agent gets one `say`, the
one in `tools`. `isOn(sessionId)` tells whether the voice is on in a chat, and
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
stop the voice workers or remove a model from memory; they stay until the page
closes.

## Voice languages

The user chooses the voice language with a right-click on the speaker button.
The menu opens with a right-click, the Menu key, Shift+F10, or a long press on a
touch screen. It lists the languages of the voice models that have a runtime on
the page, each once, in the order of `models.json`. Each row has the name of the
language in that language and its badge (`EN`, `VI`, `CN` for Chinese, or the
code in capital letters), and a check mark on the current one.

- The badge on the speaker shows the language of the voice in the active chat.
- With fewer than two languages there is no badge and no menu.
- Choosing a language saves it, turns the voice on, and starts loading that
  voice. The button shows a thin progress ring and the load percent while it
  loads.
- The choice belongs to the chat. It is saved in the session metadata under
  `preferences["voice.language"]`. Another chat keeps its own language, and the
  choice survives a reload.
- The language of a chat is the saved choice, else the `language` option, else
  the document language, else the first language.
- While Live is on, the speaker offers no language menu. To change the
  language, end Live, choose on the speaker, and start Live again.
- The microphone has its own language menu; see
  [Languages and models](./languages.md). The two languages
  are independent.

Pass `languages`, for example `agentVoice({ languages: ["en", "vi"] })`, to
offer only some languages, in that order, as far as a voice model with a runtime
has them. Codes match like `language`. A code that no voice model of
`models.json` has gives one console warning that names it. When no code matches,
every language is offered. With one language left there is no badge and no menu.

### The preferred language of the agent

After the user chooses a language in a chat, every message of that chat carries
hidden text for the model, also when the voice is off later:

```text
# Preferred language
The user prefers Vietnamese (vi).
Write and speak in Vietnamese, unless the user asks for another language.
```

The text uses the same hidden-text key as Live's text. A message that Live also
adds text to carries both, each once. The chat does not show this text. Without
a choice in this chat, nothing is added.

Set `languagePrompt` to a string to replace the text, or to `""` to switch it
off.

## Volume

The speaker's menu shows a vertical slider from 0 to 100 %, in steps of 5. The
percent is above the slider and a loudspeaker icon is below it. The menu opens on
right-click, the Menu key or a long press. It also opens when the mouse rests on the
speaker for 300 ms.

- Drag the slider, or turn the mouse wheel over the button or the menu. One notch of
  a mouse wheel (100 px) is one step. A touchpad adds up small movements. Wheel up is
  louder.
- With the keyboard, use the arrow keys on the slider.
- 0 % is silent. The voice stays on and its icon does not change.
- The value belongs to the chat. It is saved in the chat's preferences under
  `preferences["voice.volume"]`: at the end of a drag, on each key press, and 300 ms
  after the last wheel step. A new chat starts with the `volume` option.
- The loudness is `(volume / 100)^2`, so 50 % is 12 dB less than 100 %.
- A voice model changes its sentence at once. The system voice reads the volume for
  each new sentence, because a browser cannot change a sentence that is speaking.
- While Live runs, the menu shows only the volume. The languages are locked.

## Options

| Option | Default | Meaning |
|---|---|---|
| `defaultOn` | `false` | State of a chat where nobody chose on or off yet. `true` loads nothing when the page opens. |
| `baseUrl` | `"/web-agent-whisper/"` | Folder that holds `models/` and `ort/`. |
| `modelUrl` | `baseUrl + "models/"` | Overrides only the model folder. |
| `wasmUrl` | `baseUrl + "ort/"` | Overrides only the ONNX Runtime folder. |
| `language` | the document language, then the first language | The voice language of a new chat, for example `"vi"`. The user's choice on the speaker wins. Without a language list it is the system voice language. |
| `languages` | all | The languages the speaker menu offers, in this order. |
| `languagePrompt` | the preferred-language text | Replaces the hidden text. `""` adds none. |
| `voices` | none | Settings of one voice model by its id, for example `{ "kitten-nano-en": { speaker: "danny" } }`. |
| `kokoro` | `true` | `false` turns Kokoro off even when `runtimes` holds `kokoroRuntime()`. `true` or `{ baseUrl?, modelUrl?, wasmUrl?, voice? }` sets Kokoro's folders and voice. |
| `runtimes` | none | Voice engines. `[kittenRuntime()]` adds Kitten, `[pocketRuntime()]` adds Pocket Voices (Vietnamese and Chinese), `[kokoroRuntime()]` adds Kokoro. Without one, the system voice speaks. |
| `lang` | the document language, then `"en-US"` | Language tag used to pick the system voice when no voice model is chosen, for example `"en-US"`. |
| `voice` | none | Exact system voice name. An unknown name logs one warning and falls back to the language. |
| `rate` | `1` | Speech rate for every utterance. Also the speed of the Kitten and Kokoro voices. |
| `pitch` | `1` | Speech pitch for every utterance of the system voice. |
| `volume` | `100` | Loudness of a new chat, 0 to 100. The user's choice on the speaker wins. |
| `maxChars` | `500` | Longest text the `say` tool speaks, in characters. |
| `sentenceTimeoutMs` | `15000` | Base limit for one sentence of the system voice. The limit grows by 150 ms per character, divided by `rate`. |
| `labels` | English strings | Replaces any of the button strings. |
| `onError` | none | Called with `{ code, message }` for a speech failure, a sentence timeout, or a voice model that could not load. |

## The Kitten voice

```ts
import { agentVoice } from "@cuatoi/web-agent-whisper";
import { kittenRuntime } from "@cuatoi/web-agent-whisper/kitten";

const voice = agentVoice({
  runtimes: [kittenRuntime()],
  voices: { "kitten-nano-en": { speaker: "danny" } }, // the default is "serena"
});
```

- **Size.** The model is 17 MB and the ten voice rows are 5 MB. The whole model
  folder is about 23 MB.
- **One worker per voice model.** A page loads a voice when the user turns it
  on, chooses its language, Live starts, or the agent first speaks with it.
  Opening a page or a chat loads nothing.
- **At most two voices in memory.** When a third voice loads, the voice unused
  for the longest is disposed. A voice that is speaking is never disposed.
- **The browser caches the files** in `web-agent-whisper-kitten`, one copy of
  each file. A new sha256 in `models.json` loads the new file.
- **All files come from your own web server.** The Kitten worker allows only
  the model folder and the ONNX Runtime folder. It needs the policy
  `script-src 'self' 'wasm-unsafe-eval'` and `worker-src 'self'`.
- **One thread.** Kitten needs no cross-origin isolation headers.
- **English only.** Kitten speaks English. Vietnamese and Chinese voices come
  from Pocket Voices.

## The Pocket voices

```ts
import { agentVoice } from "@cuatoi/web-agent-whisper";
import { pocketRuntime } from "@cuatoi/web-agent-whisper/pocket";

const voice = agentVoice({
  runtimes: [pocketRuntime()],
  voices: {
    "pocket-vi": { speaker: "male" }, // the default is "female"
    "pocket-zh": { speaker: "male-1" }, // the default is "female-2"
  },
});
```

- **Size.** Each language model is about 14 MB, plus its JavaScript text-rule
  files. No extra npm package is needed (`kokoro-js` is not used).
- **Speakers.** `pocket-vi` (v0.2.3) has `female` (default) and `male`.
  `pocket-zh` has `female-2` (default) and `male-1`.
- **Integrity.** The worker checks the sha256 of each text-rule file against
  `models.json` before it loads the file with `import()` from the same address.
  A changed file is refused and the system voice speaks instead. The browser offers
  `crypto.subtle` only in a secure context (HTTPS or `localhost`). On a page served
  over plain HTTP from another address, the workers skip the sha256 check and load the
  files without it.
- **Browser cache.** Files are cached in `web-agent-whisper-pocket`, one copy of
  each file. A new sha256 in `models.json` loads the new file.
- **Security policy and threads.** Works with
  `script-src 'self' 'wasm-unsafe-eval'` and `worker-src 'self'`, with no
  requests to another server and one thread (no cross-origin isolation headers
  needed).
- **Vietnamese dates.** The runtime rewrites `ngày d/m` (for example
  `ngày 15/1`) to `ngày d tháng m` before calling `g2p.js`.
- **Chinese mixed English.** The Chinese voice spells English words letter by
  letter. When `pocket-zh` is listed, the `say` tool's `model` description asks
  the agent to write names and terms in Chinese where a common Chinese word
  exists, and numbers in the usual Chinese way.
- **Voice notes.** Both voices are computer-made. The Vietnamese voice uses a
  northern accent. No native speaker has checked the Chinese voices yet. Do not
  use either voice to imitate a person.
- **Loudness.** Kitten and the Pocket voices apply a fixed gain per speaker so
  they play at about the same level (near -20 dBFS mean speech level). Kokoro
  stays as it is.

## The Kokoro voice

Kokoro needs `runtimes: [kokoroRuntime()]` and the `kokoro` option is on unless
you set `kokoro: false`:

```ts
agentVoice({ kokoro: false }); // the system voice only, no Kokoro file is requested
agentVoice({ runtimes: [kokoroRuntime()], kokoro: { baseUrl: "assets/", voice: "af_heart" } });
```

- **One worker per page for one pair of folders.** Two chat panels with the
  same folders share the worker and the model. The model loads once.
- **Size.** The model file is about 326 MB. In the browser the model can use up
  to 1.6 GB of memory.
- **The browser caches the model file** in `web-agent-whisper-kokoro`. A second
  page load reads the file from the cache and downloads 0 bytes.
- **The files** are `models/models.json` with a `kokoro` entry, the model file,
  the voice files, the tokenizer and config files, and the `ort/` folder. A
  voice file in the model folder wins over the one in `kokoro-js`.
- **Response headers.** Add the two headers in
  [Getting started with dictation](./dictation-setup.md#3-set-the-response-headers)
  to use more than one thread.

## When a voice cannot load

The wake-up of the voice model starts a load attempt. The rows below hold for
Kitten and Kokoro alike:

| What happens | What the user sees | What speaks |
|---|---|---|
| A model file or a voice file is missing or damaged | One console warning and one `onError("voice-load")`; the button shows the voice on | The system voice in the model's language |
| `models.json` has no entry for the voice model, or an older Kokoro `models.json` has no `kokoro` field | The same warning and error | The system voice in the model's language |
| The browser cannot run the model | The same warning and error | The system voice in the model's language |
| A Kokoro download makes no progress for 60 seconds, or is not ready 120 seconds after the last byte | The same warning and error | The system voice in the model's language |
| The voice failed, and the computer has no system voice for that language | `say` returns `Speech is not available on this computer.` | Nothing |

After a load failure, the voice stays in the failed state, and `say` starts no
new attempt. Turn the voice off and on again to start a new attempt. When the
files are back, the new attempt loads the voice.

A fallback speaks with the system voice whose language matches the model's
language, for example a Vietnamese system voice for `pocket-vi`. Without a
voice model at all, the system voice uses `lang` or the document language.

The console warning gives the cause and names the `copy-assets` command.

## The `say` tool

`say({ text, model? })` speaks `text` and waits for the sound to end before it
returns `{"spoken":true}`. Two `say` calls at the same time speak one after the
other.

- Without `model`, the chosen voice speaks: the voice of the language chosen on
  the speaker, or the system voice when no voice model is there.
- With `model`, that voice speaks this call only. The user's choice does not
  change. Use this only when the agent has to speak another language than the
  chosen one.
- With two or more voice models, the `say` tool of `toolProvider` has `model`
  as an enum of the model ids, and its description lists `id: language` for
  each one, for example `pocket-vi: Vietnamese`. With one voice, or with no
  `models.json`, the tool has no `model` parameter. `sayTool` never has one.
- An unknown `model` returns `Unknown voice model. Use one of: ...` and speaks
  nothing.
- The text is cut into sentences with `Intl.Segmenter` in the voice's language.
  A sentence longer than 250 characters is cut into pieces at a comma, a
  semicolon, a colon or a space. The next piece is made while the current piece
  plays.

| Result | Meaning |
|---|---|
| `Text must be 1-500 characters.` | The text was empty or longer than `maxChars` (default `500`). Nothing was spoken. |
| `Unknown voice model. Use one of: ...` | `model` is not one of the voice models of `models.json`. Nothing was spoken. |
| `Speech is not available on this computer.` | The voice failed and no system voice matches its language, or the page has no voice and no system voice. |
| `The user turned the agent voice off. Reply in text.` | The voice is off for this chat. |
| `Speech failed: <message>.` | A sentence or a piece failed. `onError` receives `code: "speech-failed"`. |
| `Speech failed: audio is blocked.` | The browser did not start the sound in 5 seconds, because the user has not used the page yet. `onError` receives `code: "speech-failed"`. |
| `Speech timed out.` | One sentence or one piece did not end before its limit. `onError` receives `code: "timeout"`. |
| `Stopped.` | The turn was stopped, the chat changed, or the session was closed, while the tool spoke. |

Every error has `isError: true`. Turning the voice off while the agent is
speaking in this chat stops the sound at once. With the system voice, it calls
`speechSynthesis.cancel()`, which also stops speech that the host started at
that moment.

A chat change stops a sentence that is being made for the old chat: the new chat
does not hear it.

The text is for the model. In the chat, the voice-off result shows as
`<agent> could not speak: the agent voice is off.`, so the user does not see the
instruction "Reply in text.". Other failures show their result text.

After the user presses Stop, core replaces the tool result with
`Tool execution aborted.`, so the model does not see `Stopped.`. The speech still
stops at once.

## Button states

| State | Icon | Label and tooltip |
|---|---|---|
| Voice loading | `volume_up`, thin progress ring | `Turn off agent voice. Loading natural voice: 48%` |
| Voice on | `volume_up` | `Turn off agent voice` |
| Voice off | `volume_off` | `Turn on agent voice` |
| No voice and no system voice | `volume_off`, disabled | `Agent voice is not available on this computer` |

The badge of the chosen language is drawn on the button in every state.

## Browser limits

- **Linux Chrome needs a flag for the system voice.** Launch Chrome with
  `--enable-speech-dispatcher` and install `speech-dispatcher` with a local
  synthesizer such as `espeak-ng`. Without that flag, `getVoices()` returns no
  local voices. Kitten and Kokoro need no flag.
- **One user action is required before speech.** Browsers block sound until the
  user clicks, taps, or presses a key on the page once. With a voice model, the
  browser does not start the sound before the first user action, and `say`
  returns `Speech failed: audio is blocked.` after 5 seconds.
- **Turning the voice off cancels the system speech.** When the agent is speaking
  in this chat with the system voice, turning the voice off calls
  `speechSynthesis.cancel()`. That call also stops speech that the host started
  at that moment. With a voice model, turning the voice off stops only the
  agent's sound.

## Your own voice engine

A voice runtime runs the models of one `runtime` value of `models.json`. Pass
your own in `runtimes`:

```ts
import type { VoiceContext, VoiceEngine, VoiceModel, VoiceRuntime } from "@cuatoi/web-agent-whisper";

const myRuntime: VoiceRuntime = {
  id: "my-voice", // the runtime value of the models it runs
  createVoice(model: VoiceModel, ctx: VoiceContext): VoiceEngine {
    return {
      async load(onPercent) { onPercent(100); },
      async make(sentence, { speed, signal }) {
        return { samples: new Float32Array(24000), sampleRate: 24000 };
      },
      dispose() {},
    };
  },
};
```

- `VoiceModel` is one entry of the `tts` list: `id`, `runtime`, `dir`,
  `languages`, `files` and `options`.
- `VoiceContext` holds `modelUrl` (the absolute folder of `models.json`),
  `wasmUrl` (the absolute ONNX Runtime folder) and `speaker` (the `kokoro.voice`
  option, or `voices[model.id].speaker`).
- `VoiceEngine.load` rejects on a failure; the next use calls it again.
  `make` returns mono samples and their sample rate.

## Licence

`kokoro-js` uses the `phonemizer` package. `phonemizer` contains eSpeak NG, which
is licensed under the GNU General Public License, version 3 (GPL-3.0).

An app that imports `@cuatoi/web-agent-whisper/kitten` or
`@cuatoi/web-agent-whisper/kokoro` has this code in its build output, also when
the runtime is not used. An app that imports neither has no `kokoro-js` code.
Check the licence before you give the app to others. See `NOTICE` in the package.

## Exported names

- `agentVoice(options)` returns an `AgentVoice`.
- `AgentVoice` holds `toggle`, `sayTool`, `toolProvider`, `isOn(sessionId)` and `setOn(sessionId, on)`.
- `AgentVoiceOptions` describes the options.
- `VoiceModelOptions` describes one entry of the `voices` option.
- `AgentVoiceKokoroOptions` describes the `kokoro` object option.
- `kittenRuntime()`, from `@cuatoi/web-agent-whisper/kitten`, returns the Kitten `VoiceRuntime` for the `runtimes` option.
- `pocketRuntime()`, from `@cuatoi/web-agent-whisper/pocket`, returns the Pocket Voices `VoiceRuntime` (Vietnamese and Chinese) for the `runtimes` option.
- `kokoroRuntime()`, from `@cuatoi/web-agent-whisper/kokoro`, returns the Kokoro `VoiceRuntime` for the `runtimes` option.
- `VoiceRuntime`, `VoiceEngine`, `VoiceModel` and `VoiceContext` describe a voice engine.
- `AgentVoiceLabels` describes the button strings, including `volume`, the name of the volume slider.
- `AgentVoiceErrorInfo` is the object that `onError` receives.
- `AgentVoiceErrorCode` is `"speech-failed"`, `"timeout"`, or `"voice-load"`.
