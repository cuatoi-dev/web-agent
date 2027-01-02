import type { SessionPreferences } from "@cuatoi/web-agent-core";
import type { RuntimeEngineEntry } from "./models-manifest.types.js";
import type { RuntimeContext, SttModel, SttRuntime } from "./runtime.types.js";

// ---- speech models and languages on the page (internal, not exported from index.ts) ----

/** Thrown by the engine when the model or runtime fails to load. */
export interface WhisperEngineError extends Error {
  kind: "load" | "infer";
}

/** The page side of a speech engine: Whisper's worker client, or a runtime's engine through engineFromRuntime(). */
export interface WhisperEngine {
  /** Starts loading once; later calls return the same promise until it fails. */
  ensureLoaded(): Promise<void>;
  /** True from the first `ensureLoaded()` until "ready" or a failure. */
  isLoading(): boolean;
  /** Last overall load percent, 0-100. */
  percent(): number;
  /** True while loading, after the download: the model is unpacked and started. */
  isStarting(): boolean;
  /** Called on every progress change. Returns an unsubscribe function. */
  onProgress(listener: (pct: number) => void): () => void;
  /** Transcribes a COPY of `audio` (the caller keeps its array for Retry). */
  transcribe(audio: Float32Array): Promise<string>;
  dispose(): void;
}

/** What the page reads from `models.json`, once. */
export interface PageManifest {
  /** The `stt` list; without one, the model of the `whisper` field; else []. */
  stt: SttModel[];
  /** The `tts` list: the voice models. */
  tts: SttModel[];
  /** `vad.file`, relative to the model folder; null when missing. */
  vadFile: string | null;
  /** `runtimes`: the engine file and its sha256 per runtime id. */
  runtimes: Record<string, RuntimeEngineEntry>;
}

/** The model and language for the next recording or Live start. */
export interface SpeechChoice {
  /** Folder of `models.json`, ending in "/". */
  modelUrl: string;
  /** Folder of the ONNX Runtime files, ending in "/". */
  wasmUrl: string;
  /** The language to listen in; undefined without a language list (today's rule: Whisper's default). */
  language: string | undefined;
  /** The chosen model; null when `models.json` is missing or lists no model the page can run. */
  model: SttModel | null;
  /** The host's runtime for `model`; null for the built-in "transformers" runtime. */
  runtime: SttRuntime | null;
  /** What the runtime gets; null exactly when `model` is null. */
  ctx: RuntimeContext | null;
}

/** The engine that dictation and Live share. It picks model and language again after `reselect()`. */
export interface SpeechEngines extends WhisperEngine {
  /** The next `ensureLoaded()` or `transcribe()` picks model and language again. A running load goes on. */
  reselect(): void;
  /**
   * Transcribes; with `limitMs`, a transcription of the loaded model that takes longer ends its worker and
   * rejects (the load before it does not count; it has its own limit).
   */
  transcribe(audio: Float32Array, limitMs?: number): Promise<string>;
  /**
   * The user dropped the recording. A transcription that runs in a loaded model ends its worker (it may be
   * dead without an event); the next use loads again. During a load nothing changes: the load goes on.
   */
  cancelTranscription(): void;
}

export interface SpeechSelectorOptions {
  modelUrl: string;
  wasmUrl: string;
  language: string | undefined;
  words: string[];
  /** The host's `languages` option: only these languages, in this order. undefined: all. */
  languages?: string[];
  runtimes: SttRuntime[];
  readManifest: (modelUrl: string) => Promise<PageManifest | null>;
  documentLang: () => string;
}

/** Which model and language dictation and Live use, and the language the user chose in this chat. */
export interface SpeechSelector {
  /** Reads models.json, once. Later calls return the same promise. */
  read(): Promise<void>;
  attach(prefs: SessionPreferences): void;
  /** The languages the menu offers: 2 or more, else [] (no badge and no menu). */
  languages(): string[];
  /** The language of the active chat; undefined with no language list. */
  current(): string | undefined;
  /** Saves the user's choice in the active chat. */
  set(code: string): void;
  /** What the next engine uses. Waits for models.json when it is not read yet. */
  choose(): SpeechChoice | Promise<SpeechChoice>;
}

/** The fetch that reads models.json. */
export type FetchFn = (input: string, init?: RequestInit) => Promise<Response>;
