import { cleanTranscript } from "./audio-utils.js";
import { startCapture } from "./capture.js";
import { createWhisperEngine } from "./engine.js";
import { dictationLinks, voiceLinks } from "./links.js";
import { createLiveMode } from "./live-mode.js";
import { createDictationProvider } from "./provider.js";
import { startRecording } from "./recorder.js";
import { kokoroOf } from "./kokoro-link.js";
import { warnMissingKokoro } from "./kokoro-hint.js";
import { readPageManifest, whisperSpecOf } from "./models-manifest.js";
import { engineFromRuntime } from "./speech-engines.js";
import { pagePlayer } from "./audio-player.js";
import { createSpeechDetector } from "./vad.js";
import { createAgentVoice } from "./voice.js";
import type {
  AgentVoice,
  AgentVoiceOptions,
  LiveModeOptions,
  LiveModeProvider,
  SpeechSynthesisLike,
  SpeechUtteranceLike,
  WhisperDictationOptions,
  WhisperDictationProvider,
} from "./types.js";

export { DEFAULT_WHISPER_LABELS } from "./labels.js";
export type { RuntimeContext, SttEngine, SttModel, SttRuntime, VoiceRuntime } from "./runtime.types.js";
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
  AgentVoiceKokoroOptions,
  AgentVoiceLabels,
  AgentVoiceOptions,
} from "./types.js";
export type {
  LiveModeErrorCode,
  LiveModeErrorInfo,
  LiveModeLabels,
  LiveModeOptions,
  LiveModeProvider,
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
    createEngine: (c) => (c.runtime && c.model && c.ctx
      ? engineFromRuntime(c.runtime.createEngine(c.model, c.ctx))
      : createWhisperEngine(c.modelUrl, c.wasmUrl, undefined, c.language, whisperSpecOf(c.model))),
    readManifest: (modelUrl) => readPageManifest(modelUrl),
    documentLang: () => document.documentElement.lang,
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
    baseURI: () => (typeof document === "undefined" ? "" : document.baseURI),
    kokoro: kokoroOf(options.runtimes),
    missingKokoro: (modelUrl) => void warnMissingKokoro(modelUrl),
    player: pagePlayer,
  });
}

/** Returns the Live button: one press starts a spoken conversation with the agent. */
export function liveMode(options: LiveModeOptions): LiveModeProvider {
  const dictation = dictationLinks.get(options.dictation);
  if (!dictation) throw new TypeError("liveMode: `dictation` must be the provider that whisperDictation() returned.");
  const voice = voiceLinks.get(options.voice);
  if (!voice) throw new TypeError("liveMode: `voice` must be the object that agentVoice() returned.");
  return createLiveMode(options, {
    dictation,
    voice,
    startCapture: () => startCapture(),
    createDetector: () => createSpeechDetector(dictation.modelUrl, dictation.wasmUrl),
    loadSpeech: () => {
      dictation.engine().reselect(); // Live reads the microphone's language when it starts
      return dictation.engine().ensureLoaded();
    },
    speechPercent: () => dictation.engine().percent(),
    onSpeechProgress: (listener) => dictation.engine().onProgress(listener),
    // The only call into the speech engine. Another engine replaces this line, not live-mode.ts.
    transcribe: async (audio) => cleanTranscript(await dictation.engine().transcribe(audio)),
    createResizeObserver: (callback) => new ResizeObserver(() => callback()),
    hasBox: (el) => el.isConnected && el.getClientRects().length > 0,
    document,
  });
}
