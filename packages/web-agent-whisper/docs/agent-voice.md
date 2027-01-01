---
title: Agent voice
---

# Agent voice

`agentVoice()` gives the agent a voice. The model calls the `say` tool to speak
a short update with the browser's speech engine, and the user turns the voice on
or off with a speaker button in the composer.

The speech engine is the browser's `speechSynthesis`. No model is loaded and no
request leaves the page. Only installed voices are used. A voice whose
`localService` is `false` is never chosen. When `voice` is unset (or not found),
it picks an exact match for `lang` (or the document language, or `"en-US"`), then
falls back to the same base language (for example, `"en-GB"` for `"en-US"`).

## Add the voice to a chat panel

```ts
import { agentVoice } from "@cuatoi/web-agent-whisper";

const voice = agentVoice({ defaultOn: false });
panel.attachmentProviders = [whisperDictation({}), voice.toggle];
panel.tools = [voice.sayTool];
```

`agentVoice(options)` returns an `AgentVoice`: `toggle` is an attachment
provider that draws the speaker button, and `sayTool` is the tool the model
calls. `isOn(sessionId)` tells whether the voice is on in a chat, and
`setOn(sessionId, on)` turns it on or off. Turning it off stops the speech in
that chat, as the button does. All parts share one state.

The voice state is kept per chat in memory until the page reloads. A chat with
no entry uses `defaultOn`. The panel tells the provider the active chat id
through `AttachmentProvider.onSessionChange`.

When the session closes, the panel calls `toggle.dispose()`. It stops the
sentence that is speaking, and that `say` call returns `Stopped.`. The state
stays, so a host can use the same `AgentVoice` again.

## Options

| Option | Default | Meaning |
|---|---|---|
| `defaultOn` | `false` | State of a chat with no entry yet. |
| `lang` | the document language, then `"en-US"` | Language tag used to pick a voice, for example `"en-US"`. System voice only. |
| `voice` | none | Exact voice name. An unknown name logs one warning and falls back to the language. System voice only. |
| `rate` | `1` | Speech rate for every utterance. Also the Kokoro speed. |
| `pitch` | `1` | Speech pitch for every utterance. System voice only. |
| `maxChars` | `500` | Longest text the `say` tool speaks, in characters. |
| `sentenceTimeoutMs` | `15000` | Base limit for one sentence. The limit grows by 150 ms per character, divided by `rate`. System voice only. |
| `labels` | English strings | Replaces any of the button strings. |
| `onError` | none | Called with `{ code, message }` for a speech failure, a sentence timeout, or a Kokoro model that could not load. |
| `kokoro` | `false` | `boolean` or `{ baseUrl?, modelUrl?, wasmUrl?, voice? }`. Speaks with the Kokoro model, from your own web server. |

## Button states

| State | Icon | Label and tooltip |
|---|---|---|
| No usable voice | `volume_off`, disabled | `Agent voice is not available on this computer` |
| Loading (Kokoro) | `volume_up`, thin progress ring | `Turn off agent voice. Loading natural voice: 48%` |
| Voice on | `volume_up` | `Turn off agent voice` |
| Voice off | `volume_off` | `Turn on agent voice` |

With `kokoro`, the button is never disabled. Without `kokoro`, the button
becomes active when a `voiceschanged` event brings a matching local voice.

## The `say` tool

`say({ text })` speaks `text`, one sentence at a time, and waits for every
sentence to finish before it returns `{"spoken":true}`. Two `say` calls at the
same time speak one after the other.

| Result | Meaning |
|---|---|
| `Text must be 1-500 characters.` | The text was empty or longer than `maxChars` (default `500`). Nothing was spoken. |
| `Speech is not available on this computer.` | No installed voice matches the language. |
| `The user turned the agent voice off. Reply in text.` | The voice is off for this chat. |
| `Speech failed: <error>.` | The engine fired an `error` event. `onError` receives `code: "speech-failed"`. |
| `Speech failed: audio is blocked.` | The browser did not start the sound in 5 seconds, because the user has not used the page yet. `onError` receives `code: "speech-failed"`. |
| `Speech timed out.` | One sentence did not end before its limit. `onError` receives `code: "timeout"`. |
| `Stopped.` | The turn was stopped, or the session was closed, while the tool spoke. |

Every error has `isError: true`. Turning the voice off while the agent is
speaking in this chat stops the speech at once with `speechSynthesis.cancel()`.
That call also stops speech that the host started at that moment.

The text is for the model. In the chat, the voice-off result shows as
`<agent> could not speak: the agent voice is off.`, so the user does not see the
instruction "Reply in text.". Other failures show their result text.

After the user presses Stop, core replaces the tool result with
`Tool execution aborted.`, so the model does not see `Stopped.`. The speech
still stops at once.

## Files the Kokoro voice needs

The `copy-assets` command writes these files to your web server:

- `models/models.json` with a `kokoro` entry (`dir`, `file`, `sha256`, `voices`)
- the model file (`<dir>/<file>`)
- the voice files (`<dir>/voices/<name>.bin`)
- `<dir>/tokenizer.json` and `<dir>/tokenizer_config.json`
- the `ort/` folder (`ort-wasm-simd-threaded.mjs` and `ort-wasm-simd-threaded.wasm`)

The worker downloads nothing from external hosts at run time. Every request
outside the page's origin, the model folder, and the ONNX Runtime folder is
refused.

When the Kokoro model cannot load, `onError` receives `code: "voice-load"` once
for each load attempt, and the system voice speaks instead.

## Browser limits

- **Linux Chrome needs a flag.** Launch Chrome with `--enable-speech-dispatcher`
  and install `speech-dispatcher` with a local synthesizer such as `espeak-ng`.
  Without that flag, `getVoices()` returns no local voices.
- **One user action is required before speech.** Browsers block programmatic
  `speechSynthesis.speak()` until the user clicks, taps, or presses a key on the
  page.
- **Turning the voice off cancels the agent's speech.** When the agent is
  speaking in this chat, turning the voice off calls
  `speechSynthesis.cancel()`. That call also stops speech that the host started
  at that moment. When the agent is not speaking in this chat, nothing is
  cancelled.

## Exported names

- `agentVoice(options)` returns an `AgentVoice`.
- `AgentVoice` holds `toggle`, `sayTool`, `isOn(sessionId)` and `setOn(sessionId, on)`.
- `AgentVoiceOptions` describes the options.
- `AgentVoiceKokoroOptions` describes the `kokoro` object option.
- `AgentVoiceLabels` describes the button strings.
- `AgentVoiceErrorInfo` is the object that `onError` receives.
- `AgentVoiceErrorCode` is `"speech-failed"`, `"timeout"`, or `"voice-load"`.
