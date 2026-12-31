---
title: Dictation options and API
---

# Dictation options and API

## Options

`whisperDictation(options)` returns an attachment provider for the chat panel. All
options are optional.

| Option | Default | Meaning |
|---|---|---|
| `baseUrl` | `"/web-agent-whisper/"` | Folder that holds `models/` and `ort/`. |
| `modelUrl` | `baseUrl + "models/"` | Overrides only the model folder. |
| `wasmUrl` | `baseUrl + "ort/"` | Overrides only the ONNX Runtime folder. |
| `maxSeconds` | `120` | Recording stops and transcribes by itself at this length. |
| `language` | `"en"` | Source language for a multilingual model, for example `"fr"`. An English-only model ignores it and logs one warning. |
| `labels` | English strings | Replaces any of the strings below. Missing keys keep the default. |
| `onError` | none | Called with `{ code, message }` for every error shown. |

## What the user sees

| State | Button | Status line in the input box |
|---|---|---|
| Ready | Microphone | None |
| Listening | Red stop button | Red dot, elapsed time and "Listening...", or the load percent while the model loads |
| Transcribing | Microphone, disabled | "Transcribing...", or the load percent |
| Error | Microphone | The error text, a "?" with help, and **Retry** if the model failed to load |
| Not supported | Microphone, disabled | None. The tooltip gives the reason. |

- Press the button again to stop. Recording also stops at `maxSeconds`.
- Press Escape while listening to throw the recording away.
- The text replaces the selection, or goes in at the caret. One space is added
  before it when needed.
- Dictation never sends a message.
- Amounts of money are written with the currency word, for example `20 dollars` or `twenty dollars`. A currency symbol such as `$`, `£`, `€` or `¥` is never written.
- If the model fails to load, the recording is kept. **Retry** transcribes it again.

## Labels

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

## Error codes

`onError` receives `{ code, message }`. `message` is the label text the user sees.

| Code | Message |
|---|---|
| `mic-blocked` | Microphone access is blocked. |
| `no-mic` | No microphone found. |
| `model-load` | Speech model failed to load. |
| `no-speech` | No speech heard. |

## Exports

- `whisperDictation(options)` returns the attachment provider.
- `DEFAULT_WHISPER_LABELS` holds the English strings.
- `WhisperDictationOptions` describes the options.
- `WhisperDictationLabels` describes the labels.
- `WhisperDictationErrorInfo` is the object that `onError` receives.
- `WhisperDictationErrorCode` is the union of the four error codes.
- `WhisperDictationProvider` is the type of the returned provider.
