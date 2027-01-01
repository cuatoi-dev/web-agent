import type { AttachmentProvider, CustomToolDef } from "@cuatoi/web-agent-core";
import type { AgentVoiceKokoroOptions, AudioPlayer, KokoroEngine } from "./kokoro.types.js";
export type { AgentVoiceKokoroOptions };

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

/** The `code` passed to liveMode's `onError`. */
export type LiveModeErrorCode = "transcribe-failed";

/** What liveMode's `onError` receives. */
export interface LiveModeErrorInfo {
  code: LiveModeErrorCode;
  message: string;
}

/** Every word of the Live button. `{pct}` and `{time}` are replaced by the number and "0:04". */
export interface LiveModeLabels {
  /** Label and tooltip while Live is off or starting. */
  start: string;
  /** Label and tooltip while the speech models load. Contains `{pct}`. */
  loading: string;
  /** Label and tooltip while Live hears no speech. */
  listening: string;
  /** Label and tooltip while Live hears speech. Contains `{time}`. */
  hearing: string;
  /** The `message` of a "transcribe-failed" error. */
  transcribeFailed: string;
}

/** `liveMode(options)`. `dictation` and `voice` are required; the rest is optional. */
export interface LiveModeOptions {
  /** The provider `whisperDictation()` returned. Live uses its speech model and its messages. */
  dictation: WhisperDictationProvider;
  /** The object `agentVoice()` returned. Live turns its voice on while it runs. */
  voice: AgentVoice;
  /** After a pause this long, Live transcribes what the user said so far. Default 500. */
  pauseMs?: number;
  /** After this much silence, Live sends the message. Raised to `pauseMs` if smaller. Default 2000. */
  sendAfterMs?: number;
  /** Live turns off after this long with no speech. 0 means never. Default 300000. */
  idleTimeoutMs?: number;
  /** Replaces the default instructions for the agent. "" adds none. */
  prompt?: string;
  /** Replaces any of the button strings. Missing keys keep the default. */
  labels?: Partial<LiveModeLabels>;
  /** Called with `{ code, message }` when a piece of speech cannot be turned into text. */
  onError?: (info: LiveModeErrorInfo) => void;
}

/** The provider `liveMode()` returns. */
export type LiveModeProvider = AttachmentProvider;

/** The `code` passed to agentVoice's `onError`, one per speech error. */
export type AgentVoiceErrorCode = "speech-failed" | "timeout" | "voice-load";

/** What agentVoice's `onError` receives: a speech failure, a sentence timeout, or a Kokoro model that could not load. */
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
  /** Label and tooltip while the voice is on and the Kokoro model loads. Contains `{pct}`. */
  loading: string;
}

/** `agentVoice(options)` — every field optional. */
export interface AgentVoiceOptions {
  /** State of a chat where nobody chose on or off yet. Default false.
   *  `true` loads nothing by itself: the voice loads when it is first needed. */
  defaultOn?: boolean;
  /** Language tag for the voice, for example "en-US". Default: the document language, then "en-US". */
  lang?: string;
  /** Exact voice name. An unknown name warns once and falls back to the language. */
  voice?: string;
  /** Speech rate for every utterance, and the Kokoro speed. Default 1. */
  rate?: number;
  /** Speech pitch for every utterance of the system voice. Default 1. */
  pitch?: number;
  /** Longest text the say tool speaks, in characters. Default 500. */
  maxChars?: number;
  /** Base limit for one sentence of the system voice, in milliseconds. Default 15000. */
  sentenceTimeoutMs?: number;
  /** Replaces any of the button strings. Missing keys keep the default. */
  labels?: Partial<AgentVoiceLabels>;
  /** Called for a speech failure, a sentence timeout, or a Kokoro model that could not load. */
  onError?: (info: AgentVoiceErrorInfo) => void;
  /**
   * Speak with the Kokoro model in a worker. All files come from the host's own web server. The system
   * voice speaks only when the model cannot load. `true` uses the defaults. Default `true`; set `false`
   * to use the system voice only.
   */
  kokoro?: boolean | AgentVoiceKokoroOptions;
}

/** What `agentVoice()` returns. Every part shares one state. */
export interface AgentVoice {
  /** Attachment provider that draws the speaker button in the composer. */
  toggle: AttachmentProvider;
  /** The `say` tool the model calls. */
  sayTool: CustomToolDef;
  /** True when the agent voice is on in this chat, also while only Live holds it on. */
  isOn(sessionId: string): boolean;
  /** Turns the agent voice on or off in this chat and saves that with the chat, as the button does.
   *  For a chat that is not open, it is saved when the chat opens. Off stops speech in that chat. */
  setOn(sessionId: string, on: boolean): void;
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

/** One call's options for a loaded ASR pipeline. */
export interface AsrCallOptions {
  chunk_length_s: number;
  stride_length_s: number;
  language?: string;
  task?: "transcribe";
  bad_words_ids: number[][];
}

/** The part of a loaded pipeline's tokenizer used to build the currency block list. */
export interface AsrTokenizer {
  model: { vocab: string[] };
  encode(text: string, options: { add_special_tokens: boolean }): number[];
  decode(tokenIds: number[], options?: { skip_special_tokens?: boolean }): string;
}

/** A loaded ASR pipeline. */
export interface AsrPipeline {
  (audio: Float32Array, options: AsrCallOptions): Promise<{ text: string } | { text: string }[]>;
  tokenizer: AsrTokenizer;
}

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
  /** The page's base address, to make the Kokoro folders absolute. Called only with `kokoro`. */
  baseURI(): string;
  /** The page-wide Kokoro engine for this pair of absolute folders. Called only with `kokoro`. */
  kokoro(modelUrl: string, wasmUrl: string): KokoroEngine;
  /** The page-wide audio player. */
  player(): AudioPlayer;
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

// ---- speech detection, segments and microphone capture (internal, not exported from index.ts) ----

/** One 512-sample (32 ms) 16 kHz frame with its Silero speech score. */
export interface SpeechFrame {
  samples: Float32Array;
  score: number;
}

/** Segmenter thresholds, in milliseconds. */
export interface SegmenterSettings {
  pauseMs: number; // default 500
  sendAfterMs: number; // default 2000 (raised to pauseMs if smaller)
}

/** One event from the segmenter. Sample offsets are at 16 kHz from the stream start. */
export type SegmentEvent =
  | { type: "hearing" }
  | {
      type: "request";
      part: number;
      start: number;
      end: number;
      speechEnd: number;
      audio: Float32Array;
      /** Voiced spans as [start, end] samples; voiced frames with a gap of 500 ms or less are merged. */
      speech: Array<[number, number]>;
      final: boolean;
    }
  | { type: "close"; part: number };

/** Processes one frame. Events go to the `emit` callback passed to `createSegmenter`. */
export type Segmenter = (audio: Float32Array, score: number) => void;

/** Microphone error codes; the same strings dictation uses. */
export type MicrophoneErrorCode = "mic-blocked" | "no-mic";

/** Thrown or reported by the microphone capture. */
export interface MicrophoneError extends Error {
  code: MicrophoneErrorCode;
}

/** Page -> speech detection worker. */
export type VadWorkerRequest =
  | { type: "load"; modelUrl: string; wasmUrl: string }
  | { type: "audio"; samples: Float32Array; sampleRate: number };

/** Speech detection worker -> page. */
export type VadWorkerResponse =
  | { type: "ready" }
  | { type: "frame"; samples: Float32Array; score: number }
  | { type: "error"; message: string };

/** The part of a `Worker` the speech detector uses — a fake in unit tests. */
export interface VadWorkerLike {
  postMessage(message: VadWorkerRequest, transfer?: Transferable[]): void;
  onmessage: ((ev: MessageEvent<VadWorkerResponse>) => void) | null;
  onerror: ((ev: ErrorEvent) => void) | null;
  terminate(): void;
}

/** The ORT slice the detection worker uses — a fake in unit tests. */
export interface VadOrtLib {
  env: { wasm: { numThreads?: number; wasmPaths?: string | { mjs?: string; wasm?: string } } };
  Tensor: new (
    type: "float32" | "int64",
    data: Float32Array | BigInt64Array,
    dims: readonly number[],
  ) => unknown;
  InferenceSession: {
    create(
      uri: string,
      options: { executionProviders: string[]; graphOptimizationLevel: string },
    ): Promise<VadSession>;
  };
}

/** One loaded Silero session. */
export interface VadSession {
  run(feeds: Record<string, unknown>): Promise<{ output: { data: Float32Array }; stateN: unknown }>;
  release(): Promise<void>;
}

/** The page-side speech detector client. */
export interface SpeechDetector {
  /** Starts loading once; later calls return the same promise until it fails. */
  ensureLoaded(): Promise<void>;
  /** Sends mono microphone samples at `sampleRate` Hz. Buffered in the worker until ready. */
  post(samples: Float32Array, sampleRate: number): void;
  /** Called once per 512-sample frame with its score. Returns an unsubscribe function. */
  onFrame(listener: (frame: SpeechFrame) => void): () => void;
  dispose(): void;
}

/** What the microphone capture needs from the browser — fakes in unit tests. */
export interface CaptureDeps {
  getUserMedia(constraints: MediaStreamConstraints): Promise<MediaStream>;
  createAudioContext(): AudioContext;
  createWorkletNode(ctx: AudioContext, name: string): AudioWorkletNode;
  workletUrl(): string;
}

/** A running microphone capture. */
export interface MicrophoneCapture {
  /** The AudioContext sample rate, in Hz (the device's own rate). */
  readonly sampleRate: number;
  onSamples(listener: (samples: Float32Array) => void): () => void;
  /** Called with "no-mic" when a microphone track ends (unplugged). */
  onError(listener: (code: MicrophoneErrorCode) => void): () => void;
  /** Stops every track and closes the AudioContext. */
  stop(): Promise<void>;
}

/** The part the segmenter is building (internal to `segmenter.ts`). */
export interface OpenSegment {
  id: number;
  start: number;
  parts: Float32Array[];
  voiced: number[]; // sample offsets of confirmed voiced frames
  lastEnd: number;
  confirmed: boolean;
  inBurst: boolean;
  burstVoiced: number[]; // candidate voiced frames after a pause
  burstLastEnd: number;
  lastRequestedSpeechEnd: number;
}

/** One audio context with the nodes that read the microphone stream (internal to `capture.ts`). */
export interface CaptureGraph {
  ctx: AudioContext;
  node: AudioWorkletNode;
  source: MediaStreamAudioSourceNode;
}

/** The part of a ResizeObserver Live uses — a fake in unit tests. */
export interface ResizeObserverLike {
  observe(target: Element): void;
  disconnect(): void;
}
