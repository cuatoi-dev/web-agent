import type { WhisperDictationLabels } from "./types.js";

/** The English strings. A host replaces any of them with `labels`. */
export const DEFAULT_WHISPER_LABELS: Readonly<WhisperDictationLabels> = Object.freeze({
  dictate: "Dictate",
  stop: "Stop dictation",
  listening: "Listening...",
  loadingModel: "Loading speech model {pct}%",
  transcribing: "Transcribing...",
  micBlocked: "Microphone access is blocked.",
  micBlockedHelp: "Allow the microphone for this site in the browser's site settings. Then press the microphone button again.",
  noMic: "No microphone found.",
  noMicHelp: "Connect a microphone. Then press the microphone button again.",
  modelLoad: "Speech model failed to load.",
  modelLoadHelp: "The speech model files did not load from the server. Your recording is kept. Press Retry to transcribe it again.",
  noSpeech: "No speech heard.",
  noSpeechHelp: "The recording was silent. Speak closer to the microphone and try again.",
  retry: "Retry",
  help: "Help",
  needsHttps: "Dictation needs an HTTPS page",
  needsMicApi: "Dictation needs a browser with microphone access",
  needsWasm: "Dictation needs a browser with WebAssembly",
});
