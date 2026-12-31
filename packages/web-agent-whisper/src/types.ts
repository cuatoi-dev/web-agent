import type { AttachmentProvider, CustomToolDef } from "@cuatoi/web-agent-core";

/** The `code` passed to `onError`, one per error message. */
export type WhisperDictationErrorCode = "mic-blocked" | "no-mic" | "model-load" | "no-speech";

/** What `onError` receives for every error the composer shows. */
export interface WhisperDictationErrorInfo {
  code: WhisperDictationErrorCode;
  message: string;
}

/** Every visible string. `loadingModel` contains the literal `{pct}`, replaced by the number. */
export interface WhisperDictationLabels {
  dictate: string;
  stop: string;
  listening: string;
  loadingModel: string;
  transcribing: string;
  micBlocked: string;
  micBlockedHelp: string;
  noMic: string;
  noMicHelp: string;
  modelLoad: string;
  modelLoadHelp: string;
  noSpeech: string;
  noSpeechHelp: string;
  retry: string;
  help: string;
  needsHttps: string;
  needsMicApi: string;
  needsWasm: string;
}

/** `whisperDictation(options)` — every field optional. */
export interface WhisperDictationOptions {
  /** Folder that holds `models/` and `ort/`. Default `"/web-agent-whisper/"`. */
  baseUrl?: string;
  /** Overrides only the model folder. Default `baseUrl + "models/"`. */
  modelUrl?: string;
  /** Overrides only the ONNX Runtime folder. Default `baseUrl + "ort/"`. */
  wasmUrl?: string;
  /** Recording stops and transcribes by itself at this length. Default 120. */
  maxSeconds?: number;
  /** Source language for multilingual models (for example "en", "fr"). Default "en". Ignored on English-only models. */
  language?: string;
  /** Replaces any of the English strings. Missing keys keep the default. */
  labels?: Partial<WhisperDictationLabels>;
  /** Called with `{ code, message }` for every error shown. */
  onError?: (info: WhisperDictationErrorInfo) => void;
}

/** The provider `whisperDictation()` returns. */
export type WhisperDictationProvider = AttachmentProvider;

/** The `code` passed to agentVoice's `onError`, one per speech error. */
export type AgentVoiceErrorCode = "speech-failed" | "timeout";

/** What agentVoice's `onError` receives for a speech failure or a sentence timeout. */
export interface AgentVoiceErrorInfo {
  code: AgentVoiceErrorCode;
  message: string;
}

/** Every visible string of the speaker button. */
export interface AgentVoiceLabels {
  /** Label and tooltip while the voice is on. */
  on: string;
  /** Label and tooltip while the voice is off. */
  off: string;
  /** Label and tooltip when no usable voice is installed. */
  unavailable: string;
}

/** `agentVoice(options)` — every field optional. */
export interface AgentVoiceOptions {
  /** State of a chat with no entry yet. Default false. */
  defaultOn?: boolean;
  /** Language tag for the voice, for example "en-US". Default: the document language, then "en-US". */
  lang?: string;
  /** Exact voice name. An unknown name warns once and falls back to the language. */
  voice?: string;
  /** Speech rate for every utterance. Default 1. */
  rate?: number;
  /** Speech pitch for every utterance. Default 1. */
  pitch?: number;
  /** Longest text the say tool speaks, in characters. Default 500. */
  maxChars?: number;
  /** Base limit for one sentence, in milliseconds. Default 15000. */
  sentenceTimeoutMs?: number;
  /** Replaces any of the three button strings. Missing keys keep the default. */
  labels?: Partial<AgentVoiceLabels>;
  /** Called for a speech failure or a sentence timeout. */
  onError?: (info: AgentVoiceErrorInfo) => void;
}

/** The two parts `agentVoice()` returns; they share one state. */
export interface AgentVoice {
  /** Attachment provider that draws the speaker button in the composer. */
  toggle: AttachmentProvider;
  /** The `say` tool the model calls. */
  sayTool: CustomToolDef;
}

// ---- internal seams (not exported from index.ts) ----

/** Worker → page messages. */
export type WorkerResponse =
  | { type: "progress"; pct: number }
  | { type: "ready" }
  | { type: "result"; id: number; text: string }
  | { type: "error"; kind: "load" | "infer"; id?: number; message: string };

/** Page → worker messages. */
export type WorkerRequest =
  | { type: "load"; modelUrl: string; wasmUrl: string; language?: string }
  | { type: "transcribe"; id: number; audio: Float32Array };

/** The part of a `Worker` the engine uses — a fake in unit tests. */
export interface WorkerLike {
  postMessage(message: WorkerRequest, transfer?: Transferable[]): void;
  onmessage: ((ev: MessageEvent<WorkerResponse>) => void) | null;
  onerror: ((ev: ErrorEvent) => void) | null;
  terminate(): void;
}

/** Thrown by the engine when the model or runtime fails to load. */
export interface WhisperEngineError extends Error {
  kind: "load" | "infer";
}

/** Page-side client of the worker. */
export interface WhisperEngine {
  /** Starts loading once; later calls return the same promise until it fails. */
  ensureLoaded(): Promise<void>;
  /** True from the first `ensureLoaded()` until "ready" or a failure. */
  isLoading(): boolean;
  /** Last overall load percent, 0-100. */
  percent(): number;
  /** Called on every progress change. Returns an unsubscribe function. */
  onProgress(listener: (pct: number) => void): () => void;
  /** Transcribes a COPY of `audio` (the caller keeps its array for Retry). */
  transcribe(audio: Float32Array): Promise<string>;
  dispose(): void;
}

/** One running recording. */
export interface Recording {
  /** Stops and returns 16 kHz mono samples. */
  stop(): Promise<Float32Array>;
  /** Stops and throws the audio away. */
  discard(): void;
}

/** What the provider needs from the browser — fakes in unit tests. */
export interface DictationDeps {
  isSecureContext: () => boolean;
  hasGetUserMedia: () => boolean;
  hasWasm: () => boolean;
  getUserMedia: () => Promise<MediaStream>;
  startRecording: (stream: MediaStream) => Recording;
  createEngine: (modelUrl: string, wasmUrl: string, language?: string) => WhisperEngine;
  now: () => number;
  document: Document;
}

export type WhisperDtype = "fp32" | "fp16" | "q8" | "int8" | "uint8" | "q4" | "q4f16";

/** Shape of `<modelUrl>models.json` written by `web-agent-whisper copy-assets`. */
export interface ModelsManifest {
  version: 1;
  whisper: { dir: string; dtype: WhisperDtype; multilingual: boolean };
  vad: { file: string };
}

/** The slice of Transformers.js the worker uses — a fake in unit tests. */
export interface TransformersLib {
  env: {
    allowRemoteModels: boolean;
    allowLocalModels: boolean;
    localModelPath: string;
    backends: { onnx: { wasm?: { wasmPaths?: string | { mjs?: string; wasm?: string } } } };
  };
  pipeline: (
    task: "automatic-speech-recognition",
    model: string,
    options: {
      device: "wasm";
      dtype: { encoder_model: WhisperDtype; decoder_model_merged: WhisperDtype };
      progress_callback: (p: { status: string; file?: string; loaded?: number; total?: number }) => void;
    },
  ) => Promise<AsrPipeline>;
}

/** A loaded ASR pipeline. */
export type AsrPipeline = (
  audio: Float32Array,
  options: { chunk_length_s: number; stride_length_s: number; language?: string; task?: "transcribe" },
) => Promise<{ text: string } | { text: string }[]>;

export type DictationPhase = "idle" | "listening" | "transcribing";

/** What the slot draws. "error" = idle with an error set. */
export interface SlotModel {
  state: DictationPhase | "error";
  elapsed: string; // "0:07"
  statusText: string; // labels.listening / labels.transcribing / the loading text
  loadingText: string | null; // "Loading speech model 62%" while the model loads during listening
  error: { message: string; help: string; retry: boolean } | null;
}

/** The slot element, its listening-only button style, and its renderer. */
export interface SlotParts {
  root: HTMLElement;
  buttonStyle: HTMLStyleElement;
  render(m: SlotModel): void;
}

/** The part of a SpeechSynthesisVoice the voice module reads. */
export interface SpeechVoiceLike {
  name: string;
  lang: string;
  localService: boolean;
}

/** The error event fields the voice module reads. */
export interface SpeechErrorEventLike {
  error: string;
}

/** The parts of a SpeechSynthesisUtterance the voice module uses. */
export interface SpeechUtteranceLike {
  text: string;
  voice: SpeechVoiceLike | null;
  lang: string;
  rate: number;
  pitch: number;
  onend: (() => void) | null;
  onerror: ((ev: SpeechErrorEventLike) => void) | null;
}

/** The parts of `speechSynthesis` the voice module uses. */
export interface SpeechSynthesisLike {
  getVoices(): SpeechVoiceLike[];
  speak(utterance: SpeechUtteranceLike): void;
  cancel(): void;
  addEventListener(type: "voiceschanged", listener: () => void): void;
  removeEventListener(type: "voiceschanged", listener: () => void): void;
}

/** What the voice module needs from the browser — fakes in unit tests. */
export interface AgentVoiceDeps {
  /** The page's speech engine, or null when the browser has none. */
  getSynthesis(): SpeechSynthesisLike | null;
  createUtterance(text: string): SpeechUtteranceLike;
  /** The document language, for example "en-US"; "" when unset. */
  documentLang(): string;
  setTimeout(fn: () => void, ms: number): ReturnType<typeof setTimeout>;
  clearTimeout(id: ReturnType<typeof setTimeout>): void;
}

/** One sentence's ending, for the say tool's wait loop. */
export type SpeechOutcome =
  | { kind: "end" }
  | { kind: "error"; error: string }
  | { kind: "timeout" }
  | { kind: "off" }
  | { kind: "abort" };

/** Why the speaking call is asked to stop: the voice was turned off, or the provider was disposed. */
export type SpeakerStopReason = "off" | "dispose";

/** The call that currently holds the page-wide speech queue. */
export interface ActiveSpeaker {
  sessionId: string;
  stop(reason: SpeakerStopReason): void;
}
