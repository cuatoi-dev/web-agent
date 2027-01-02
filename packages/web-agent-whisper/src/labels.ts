import type { AgentVoiceLabels, LiveModeLabels, WhisperDictationLabels } from "./types.js";

/** The English strings. A host replaces any of them with `labels`. */
export const DEFAULT_WHISPER_LABELS: Readonly<WhisperDictationLabels> = Object.freeze({
  dictate: "Dictate",
  stop: "Stop dictation",
  listening: "Listening...",
  loadingModel: "Loading speech model {pct}%",
  startingModel: "Starting speech model...",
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

/** The English strings of the speaker button. A host replaces any of them with `labels`. */
export const DEFAULT_AGENT_VOICE_LABELS: Readonly<AgentVoiceLabels> = Object.freeze({
  on: "Turn off agent voice",
  off: "Turn on agent voice",
  unavailable: "Agent voice is not available on this computer",
  loading: "Turn off agent voice. Loading natural voice: {pct}%",
  volume: "Volume",
});

/** The English strings of the Live button. A host replaces any of them with `labels`. */
export const DEFAULT_LIVE_LABELS: Readonly<LiveModeLabels> = Object.freeze({
  start: "Start live conversation",
  loading: "Live: loading {pct}%. Press to stop.",
  listening: "Live: listening. Press to stop.",
  hearing: "Live: hearing you \u00b7 {time}. Press to stop.",
  transcribeFailed: "Part of the speech could not be turned into text.",
});

/** The default instructions for the agent while Live is on (hidden prompt text). */
export const DEFAULT_LIVE_PROMPT = [
  "# Live conversation",
  "The user is talking to you by voice, in short pieces.",
  "Their next words may arrive while you work, as a queued message.",
  "Talk like a helpful person on the phone, with the say tool:",
  '- First, before any other tool, acknowledge in 2 to 6 words, for example "On it." or "Sure, let me check." Do not repeat the request.',
  "- At the end, say the result itself in at most two sentences and 30 words, before your written reply. Never end a turn without it.",
  "- When you need a choice, ask by voice.",
  "For a question that needs no tool, skip the acknowledgement and say the answer.",
  "Plain spoken words only: name at most two things, no ids, no links. The written reply carries the full detail.",
].join("\n");

/** Added to the 4th tool result since the last `say` while Live runs, for the model only. */
export const LIVE_REMINDER_TEXT =
  "[Live: the user has heard nothing for a while. In your next reply, first call say with one short sentence: what you do next. Name no finding that may still change.]";
