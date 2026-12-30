import type { AttachmentProvider } from "@cuatoi/web-agent-core";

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
  /** Replaces any of the English strings. Missing keys keep the default. */
  labels?: Partial<WhisperDictationLabels>;
  /** Called with `{ code, message }` for every error shown. */
  onError?: (info: WhisperDictationErrorInfo) => void;
}

/** The provider `whisperDictation()` returns. */
export type WhisperDictationProvider = AttachmentProvider;

// ---- internal seams (not exported from index.ts) ----

/** Worker → page messages. */
export type WorkerResponse =
  | { type: "progress"; pct: number }
  | { type: "ready" }
  | { type: "result"; id: number; text: string }
  | { type: "error"; kind: "load" | "infer"; id?: number; message: string };

/** Page → worker messages. */
export type WorkerRequest =
  | { type: "load"; modelUrl: string; wasmUrl: string }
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
  createEngine: (modelUrl: string, wasmUrl: string) => WhisperEngine;
  now: () => number;
  document: Document;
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
      dtype: { encoder_model: "q8"; decoder_model_merged: "q8" };
      progress_callback: (p: { status: string; file?: string; loaded?: number; total?: number }) => void;
    },
  ) => Promise<AsrPipeline>;
}

/** A loaded ASR pipeline. */
export type AsrPipeline = (
  audio: Float32Array,
  options: { chunk_length_s: number; stride_length_s: number },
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
