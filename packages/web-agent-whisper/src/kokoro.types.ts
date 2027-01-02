// Internal types of the Kokoro voice: worker messages, the engine, the player and the seams that the
// unit tests replace. None of them is exported from index.ts.

import type { LoadClock } from "./load-watchdog.js";

/** Why a say call stops: the voice went off, the turn was stopped, or the provider was disposed. */
export type StopReason = "off" | "abort" | "dispose";

/** The stop gate of one say call. `stopped` resolves once, with the first reason. */
export interface StopGate {
  stopped: Promise<StopReason>;
  /** Removes the abort listener and the active speaker. Safe to call twice. */
  close(): void;
}

/** The `kokoro` field of models.json, checked. */
export interface KokoroEntry {
  /** One folder under the model folder, for example "kokoro-v1.0". */
  dir: string;
  /** The model file inside `dir`, for example "kokoro-v1.0.onnx" or "onnx/model.onnx". */
  file: string;
  /** Lower-case hex sha256 of the model file. It is also the cache version. */
  sha256: string;
  /** Voice names. Each file is `<dir>/voices/<name>.bin`. At least one. */
  voices: string[];
}

/** Page -> Kokoro worker. */
export type KokoroRequest =
  | { type: "load"; modelUrl: string; wasmUrl: string }
  | { type: "speak"; id: number; text: string; voice: string; speed: number }
  | { type: "visible"; visible: boolean };

/** Kokoro worker -> page. `total` is 0 when the server sent no Content-Length. */
export type KokoroResponse =
  | { type: "progress"; loaded: number; total: number }
  | { type: "alive" }
  | { type: "step"; step: "start" }
  | { type: "ready"; voices: string[] }
  | { type: "working"; id: number }
  | { type: "audio"; id: number; samples: Float32Array; sampleRate: number }
  | { type: "error"; kind: "load" | "speak"; id?: number; message: string; stall?: boolean };

/** The part of a `Worker` the engine uses — a fake in unit tests. */
export interface KokoroWorkerLike {
  postMessage(message: KokoroRequest): void;
  onmessage: ((ev: MessageEvent<KokoroResponse>) => void) | null;
  onerror: ((ev: ErrorEvent) => void) | null;
  terminate(): void;
}

export type KokoroEngineState = "idle" | "loading" | "ready" | "failed";

/** One piece of speech, as the worker made it. */
export interface KokoroPiece {
  samples: Float32Array;
  sampleRate: number;
}

/** Why a piece failed: `timeout` after 120 s, `failed` for every other reason. */
export interface KokoroPieceError extends Error {
  kind: "timeout" | "failed";
}

/** One request for a piece. After `cancel()` the page ignores its result, and `result` never settles. */
export interface KokoroJob {
  result: Promise<KokoroPiece>;
  cancel(): void;
}

/** A piece the engine waits for (internal to kokoro-engine.ts). */
export interface PendingPiece {
  resolve(piece: KokoroPiece): void;
  reject(error: KokoroPieceError): void;
  timer: ReturnType<typeof setTimeout>;
}

/** The page-wide Kokoro engine for one pair of folders. */
export interface KokoroEngine {
  state(): KokoroEngineState;
  /** Download percent of the model file, 0-100. */
  percent(): number;
  /** Load attempts so far; 0 before the first. */
  attempt(): number;
  /** Why the last load attempt failed, or null. */
  reason(): string | null;
  /** The voices of models.json once ready; [] before. */
  voices(): readonly string[];
  /** idle or failed -> loading, with a new worker. Returns the current attempt number. */
  ensureLoading(): number;
  /** Resolves when the current attempt is ready or failed; "failed" at once in idle or failed. */
  whenSettled(): Promise<"ready" | "failed">;
  /** Asks the worker for one piece. `result` rejects with a KokoroPieceError. */
  make(text: string, voice: string, speed: number): KokoroJob;
  /** Ends the worker and frees the model. A later ensureLoading starts a new worker. */
  dispose(): void;
  /** Called on every change of state or percent. Returns an unsubscribe function. */
  subscribe(listener: () => void): () => void;
}

/** The page-wide engine for a pair of folders, for example `pageKokoro`. */
export type KokoroEngines = (modelUrl: string, wasmUrl: string) => KokoroEngine;

/** What the engine needs — fakes in unit tests. */
export interface KokoroEngineDeps {
  createWorker(): KokoroWorkerLike;
  setTimeout(fn: () => void, ms: number): ReturnType<typeof setTimeout>;
  clearTimeout(id: ReturnType<typeof setTimeout>): void;
  clock?: LoadClock;
}

/** What a say call waited for (internal to voice.ts). */
export type KokoroWait =
  | { kind: "piece"; piece: KokoroPiece }
  | { kind: "error"; error: KokoroPieceError }
  | { kind: "stop"; reason: StopReason };

// ---- audio (page side) ----

/** The part of an AudioBuffer the player uses. */
export interface AudioBufferLike {
  copyToChannel(source: Float32Array, channelNumber: number): void;
}

/** The part of an AudioBufferSourceNode the player uses. */
export interface AudioSourceLike {
  buffer: AudioBufferLike | null;
  onended: (() => void) | null;
  connect(destination: unknown): void;
  start(): void;
  stop(): void;
}

/** The part of a GainNode the player uses — a fake in unit tests. */
export interface GainLike {
  readonly gain: {
    value: number;
    setTargetAtTime(target: number, startTime: number, timeConstant: number): void;
  };
  connect(destination: unknown): void;
}

/** The part of an AudioContext the player uses — a fake in unit tests. */
export interface AudioContextLike {
  readonly state: string;
  readonly destination: unknown;
  readonly currentTime: number;
  resume(): Promise<void>;
  createBuffer(numberOfChannels: number, length: number, sampleRate: number): AudioBufferLike;
  createBufferSource(): AudioSourceLike;
  createGain(): GainLike;
}

export type PlayOutcome = { kind: "end" } | { kind: "stop"; reason: StopReason } | { kind: "blocked" };

/** How `play` begins (internal to audio-player.ts). */
export type PlayStart =
  | { kind: "context"; context: AudioContextLike | null }
  | { kind: "stop"; reason: StopReason };

/** The page-wide player. */
export interface AudioPlayer {
  /** Plays mono samples until their end, or until `stopped` resolves. */
  play(samples: Float32Array, sampleRate: number, stopped: Promise<StopReason>): Promise<PlayOutcome>;
  /** Sets the loudness, 0-100, for this and every later `play`, also while a sound plays. */
  setVolume(percent: number): void;
}

/** What the player needs — fakes in unit tests. */
export interface AudioPlayerDeps {
  /** A new AudioContext, or null when the browser has none. */
  createContext(): AudioContextLike | null;
  setTimeout(fn: () => void, ms: number): ReturnType<typeof setTimeout>;
  clearTimeout(id: ReturnType<typeof setTimeout>): void;
}

// ---- worker side ----

/** The part of a Cache the model cache uses — a fake in unit tests. */
export interface CacheLike {
  match(key: string): Promise<Response | undefined>;
  put(key: string, response: Response): Promise<void>;
  keys(): Promise<readonly Request[]>;
  delete(key: string | Request): Promise<boolean>;
}

/** The part of CacheStorage (`caches`) the worker uses. */
export interface CacheStorageLike {
  open(name: string): Promise<CacheLike>;
  delete(name: string): Promise<boolean>;
}

/**
 * The browser cache that holds a file. `perFile` false: the cache holds one file (Kokoro: one model at a time).
 * true: one copy of each address (TinyASR: the engine and each model).
 */
export interface CacheSlot {
  name: string;
  perFile: boolean;
}

/** What cachedFetch needs. `caches` and `digest` are null outside a secure context. */
export interface CachedFetchDeps {
  fetch(input: string, init?: RequestInit): Promise<Response>;
  caches: CacheStorageLike | null;
  digest: ((bytes: Uint8Array<ArrayBuffer>) => Promise<string>) | null;
  now(): number;
  /** Resolves after `ms` milliseconds: the limit of a cache open or match. */
  sleep(ms: number): Promise<void>;
  /** Keeps a cache write until the worker has posted "ready". */
  later(job: () => Promise<void>): void;
}

/** A tensor as Transformers.js and kokoro-js hand it over. */
export interface KokoroTensorLike {
  type: string;
  data: unknown;
  dims: readonly number[];
}

/** What kokoro-js passes to the model function. */
export interface KokoroModelInputs {
  input_ids: KokoroTensorLike;
  style: KokoroTensorLike;
  speed: KokoroTensorLike;
}

/** The model function kokoro-js 1.2.1 calls: `await this.model(inputs)` and reads `.waveform.data`. */
export type KokoroModelFn = (inputs: KokoroModelInputs) => Promise<{ waveform: unknown }>;

/** The part of a KokoroTTS the worker uses. */
export interface KokoroTtsLike {
  readonly voices: Readonly<Record<string, unknown>>;
  generate(text: string, options: { voice: string; speed: number }): Promise<{ audio: Float32Array; sampling_rate: number }>;
}

export type KokoroTtsCtor = new (model: KokoroModelFn, tokenizer: unknown) => KokoroTtsLike;

/** The slice of Transformers.js the Kokoro worker uses — a fake in unit tests. */
export interface KokoroTransformersLib {
  env: {
    allowRemoteModels: boolean;
    allowLocalModels: boolean;
    localModelPath: string;
    useCustomCache?: boolean;
    customCache?: { match(key: string): Promise<Response | undefined>; put(key: string, res: Response): Promise<void> };
    backends: { onnx: { wasm?: { wasmPaths?: unknown } } };
  };
  AutoTokenizer: { from_pretrained(modelId: string): Promise<unknown> };
}

/** One ORT session, as the Kokoro worker uses it. */
export interface KokoroOrtSession {
  readonly inputNames: readonly string[];
  readonly outputNames: readonly string[];
  run(feeds: Record<string, unknown>): Promise<Record<string, unknown>>;
  release(): Promise<void>;
}

/** The slice of onnxruntime-web the Kokoro worker uses — a fake in unit tests. */
export interface KokoroOrtLib {
  env: { wasm: { wasmPaths?: unknown } };
  Tensor: new (type: string, data: unknown, dims: readonly number[]) => unknown;
  InferenceSession: {
    create(
      bytes: Uint8Array,
      options: { executionProviders: string[]; graphOptimizationLevel: string },
    ): Promise<KokoroOrtSession>;
  };
}

/** The three libraries the Kokoro worker loads by import(). */
export interface KokoroLibs {
  transformers: KokoroTransformersLib;
  ort: KokoroOrtLib;
  KokoroTTS: KokoroTtsCtor;
}

/** A loaded model with the voices of models.json. */
export interface KokoroLoaded {
  tts: KokoroTtsLike;
  voices: string[];
}

/** What the Kokoro worker's handler needs — fakes in unit tests. */
export interface KokoroWorkerDeps extends Omit<CachedFetchDeps, "later"> {
  loadLibs(): Promise<KokoroLibs>;
  post(message: KokoroResponse, transfer?: Transferable[]): void;
  /** The fetch guard: allow the origin of this address. */
  allow(address: string): void;
  /** The fetch guard: send addresses that start with `from` to `to` instead. */
  rewrite(from: string, to: string): void;
  stalled(): boolean;
  setVisible(visible: boolean): void;
}

/** The `kokoro` object of `agentVoice()`. Every field optional. */
export interface AgentVoiceKokoroOptions {
  /** Folder that holds `models/` and `ort/`. Default `"/web-agent-whisper/"`, as in whisperDictation(). */
  baseUrl?: string;
  /** Overrides only the model folder. Default `baseUrl + "models/"`. */
  modelUrl?: string;
  /** Overrides only the ONNX Runtime folder. Default `baseUrl + "ort/"`. */
  wasmUrl?: string;
  /** Kokoro voice, for example "af_heart". Default: the first voice in models.json. */
  voice?: string;
}

/** The parts of a worker's global scope the fetch guard uses — a fake in unit tests. */
export interface FetchGuardScope {
  fetch: typeof fetch;
  location: { href: string };
}

/** The fetch guard of one worker. */
export interface FetchGuard {
  /** Allows every request to the origin of `address`. */
  allow(address: string): void;
  /** Sends every request whose address starts with `from` to `to` plus the rest of the address. */
  rewrite(from: string, to: string): void;
}
