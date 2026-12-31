import { createWhisperEngine } from "./engine.js";
import { createDictationProvider } from "./provider.js";
import { startRecording } from "./recorder.js";
import { createAgentVoice } from "./voice.js";
import type {
  AgentVoice,
  AgentVoiceOptions,
  SpeechSynthesisLike,
  SpeechUtteranceLike,
  WhisperDictationOptions,
  WhisperDictationProvider,
} from "./types.js";

export { DEFAULT_WHISPER_LABELS } from "./labels.js";
export type {
  WhisperDictationErrorCode,
  WhisperDictationErrorInfo,
  WhisperDictationLabels,
  WhisperDictationOptions,
  WhisperDictationProvider,
} from "./types.js";
export type {
  AgentVoice,
  AgentVoiceErrorCode,
  AgentVoiceErrorInfo,
  AgentVoiceLabels,
  AgentVoiceOptions,
} from "./types.js";

/** Returns an attachment provider that adds a dictation mic to the composer. */
export function whisperDictation(options: WhisperDictationOptions = {}): WhisperDictationProvider {
  return createDictationProvider(options, {
    isSecureContext: () => globalThis.isSecureContext === true,
    hasGetUserMedia: () => typeof navigator !== "undefined" && typeof navigator.mediaDevices?.getUserMedia === "function"
      && typeof MediaRecorder !== "undefined",
    hasWasm: () => typeof WebAssembly === "object" && typeof Worker !== "undefined",
    getUserMedia: () => navigator.mediaDevices.getUserMedia({ audio: true }),
    startRecording,
    createEngine: (modelUrl, wasmUrl, language) => createWhisperEngine(modelUrl, wasmUrl, undefined, language),
    now: () => Date.now(),
    document,
  });
}

/** Returns the agent voice: a speaker toggle for the composer and a say tool. */
export function agentVoice(options: AgentVoiceOptions = {}): AgentVoice {
  return createAgentVoice(options, {
    getSynthesis: () =>
      typeof speechSynthesis === "undefined" || typeof SpeechSynthesisUtterance === "undefined"
        ? null
        : (speechSynthesis as unknown as SpeechSynthesisLike),
    createUtterance: (text) =>
      new SpeechSynthesisUtterance(text) as unknown as SpeechUtteranceLike,
    documentLang: () => (typeof document === "undefined" ? "" : document.documentElement.lang),
    setTimeout: (fn, ms) => setTimeout(fn, ms),
    clearTimeout: (id) => clearTimeout(id),
  });
}
