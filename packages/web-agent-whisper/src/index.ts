import { createWhisperEngine } from "./engine.js";
import { createDictationProvider } from "./provider.js";
import { startRecording } from "./recorder.js";
import type { WhisperDictationOptions, WhisperDictationProvider } from "./types.js";

export { DEFAULT_WHISPER_LABELS } from "./labels.js";
export type {
  WhisperDictationErrorCode,
  WhisperDictationErrorInfo,
  WhisperDictationLabels,
  WhisperDictationOptions,
  WhisperDictationProvider,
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
    createEngine: (modelUrl, wasmUrl) => createWhisperEngine(modelUrl, wasmUrl),
    now: () => Date.now(),
    document,
  });
}
