---
title: Dictation and Live in several languages
---

# Dictation and Live in several languages

Dictation and Live can listen in English, Vietnamese and Chinese with the
TinyASR engine. The user chooses the language on the microphone button. Live
listens in the same language.

The speaker has its own language menu, separate from the microphone. The agent
writes and speaks in the language the user chose there. See
[Agent voice](./agent-voice.md#voice-languages) for the speaker menu, the
`voice.language` preference and the preferred-language hidden text.

## Copy the TinyASR models

Copy the TinyASR models with `copy-assets`. This command copies English,
Vietnamese and Chinese, the TinyASR engine and Silero:

```bash
npx web-agent-whisper copy-assets ./dist/web-agent-whisper --stt tinyasr-en,tinyasr-vi,tinyasr-zh
```

`tinyasr-en` also knows Russian and Ukrainian, so the menu lists them too. To
keep Whisper for English, put `whisper-base.en` first in the list. The page uses
the first model that has the language. See
[Getting started with dictation](./dictation-setup.md) for the other options.

## Add the runtime

Import `tinyasrRuntime()` from its own entry and pass it to `whisperDictation()`:

```ts
import { agentVoice, liveMode, whisperDictation } from "@cuatoi/web-agent-whisper";
import { tinyasrRuntime } from "@cuatoi/web-agent-whisper/tinyasr";

const dictation = whisperDictation({
  baseUrl: "/web-agent-whisper/",
  runtimes: [tinyasrRuntime()],
  words: ["pounds", "dong", "yen"],
});
const voice = agentVoice({ defaultOn: false });
panel.attachmentProviders = [dictation, voice.toggle, liveMode({ dictation, voice })];
```

A page that does not import `/tinyasr` has no TinyASR code. Whisper is always
there.

TinyASR runs on one thread in a Web Worker, so it needs no isolation headers. It
needs the same Content Security Policy as Whisper: `script-src 'self'
'wasm-unsafe-eval'` and `worker-src 'self'`. The engine and the model files are
kept in the browser cache `web-agent-whisper-tinyasr`, one copy of each file. A
new sha256 in `models.json` loads the new file.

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
transcribes, and while Live is on, the microphone offers no menu.

The Live button has no badge and no menu. Live reads the microphone's language
when it starts. To change it, end Live, choose on the microphone, and start Live
again.

`zh` is simplified Chinese. Set `language: "zh-Hant"` for traditional Chinese.

## Words

`words` lists terms the engine should prefer, for example currencies and product
names. TinyASR uses the first 20 and logs one console warning when you pass more.
A similar phrase can turn into one of the terms. Whisper ignores `words`.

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
