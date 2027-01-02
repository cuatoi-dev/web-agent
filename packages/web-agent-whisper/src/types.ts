import type { AttachmentProvider, CustomToolDef, ToolProvider } from "@cuatoi/web-agent-core";
import type { AgentVoiceKokoroOptions, AudioPlayer } from "./kokoro.types.js";
import type { SttRuntime, VoiceRuntime } from "./runtime.types.js";
import type { PageManifest, SpeechChoice, WhisperEngine } from "./speech.types.js";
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
  /** After the download, while the model starts. */
  startingModel: string;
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
  /**
   * The language of a new chat, for example "vi" or "zh-Hant". With a language list in `models.json`, the user's
   * choice on the microphone wins. Without one: the source language of a multilingual Whisper model. Default:
   * the document language, then the first language of `models.json` ("en" for Whisper).
   */
  language?: string;
  /** Words the speech engine should prefer, for example product names or currencies. TinyASR uses the first 20; Whisper ignores them. */
  words?: string[];
  /**
   * The languages the microphone menu offers, in this order, as far as a model with a runtime has them, for example
   * `["en", "zh", "vi"]`. Codes match like `language`. Without this option every language is offered.
   */
  languages?: string[];
  /** Speech engines for more models of `models.json`, for example `tinyasrRuntime()`. Whisper is always there. */
  runtimes?: SttRuntime[];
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
  /** Accessible name of the volume slider. */
  volume: string;
}

/** Settings of one voice model, by model id in the `voices` option. */
export interface VoiceModelOptions {
  /** A speaker of that voice model: a Kitten voice name such as "danny", or "male" for Pocket Voices. */
  speaker?: string;
}

/** `agentVoice(options)` — every field optional. */
export interface AgentVoiceOptions {
  /** Folder that holds `models/` and `ort/`. Default `"/web-agent-whisper/"`, as in whisperDictation(). */
  baseUrl?: string;
  /** Overrides only the model folder. Default `baseUrl + "models/"`. */
  modelUrl?: string;
  /** Overrides only the ONNX Runtime folder. Default `baseUrl + "ort/"`. */
  wasmUrl?: string;
  /**
   * The language of a new chat, for example "vi" or "zh-Hant". With a language list in `models.json`, the
   * user's choice on the speaker wins. Without one: the system voice language, the document language, then "en-US".
   */
  language?: string;
  /** The languages the speaker menu offers, in this order, as far as a voice model with a runtime has them. */
  languages?: string[];
  /** Replaces the preferred-language hidden text. "" adds none. Default: the text of `preferredLanguageText()`. */
  languagePrompt?: string;
  /** Settings of one voice model, by id of its `tts` entry of `models.json`, for example `{ "kitten-nano-en": { speaker: "danny" } }`. */
  voices?: Record<string, VoiceModelOptions>;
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
  /** Loudness of a new chat, 0 to 100. Default 100. */
  volume?: number;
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
   * to use the system voice only. Kokoro needs `runtimes: [kokoroRuntime()]`.
   */
  kokoro?: boolean | AgentVoiceKokoroOptions;
  /**
   * Voice engines, for example `kittenRuntime()` from "@cuatoi/web-agent-whisper/kitten" or `kokoroRuntime()`
   * from "@cuatoi/web-agent-whisper/kokoro". Without one, the system voice speaks.
   */
  runtimes?: VoiceRuntime[];
}

/** What `agentVoice()` returns. Every part shares one state. */
export interface AgentVoice {
  /** Attachment provider that draws the speaker button in the composer. */
  toggle: AttachmentProvider;
  /** The `say` tool without the `model` parameter. Keep it for a host that passes `tools`; `toolProvider` is the one with `model`. */
  sayTool: CustomToolDef;
  /**
   * The `say` tool for `SessionConfig.toolProviders`: `load()` waits for the one read of `models.json` and
   * returns `say` with `model` when there are 2 or more usable voices. Pass it in `toolProviders`, not
   * `tools`, unless the host also wants the plain `sayTool`.
   */
  toolProvider: ToolProvider;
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
  | { type: "alive" }
  | { type: "step"; step: "start" }
  | { type: "ready" }
  | { type: "result"; id: number; text: string }
  | { type: "error"; kind: "load" | "infer"; id?: number; message: string; stall?: boolean };

/** Page → worker messages. */
export type WorkerRequest =
  | { type: "load"; modelUrl: string; wasmUrl: string; language?: string; model?: WhisperModelSpec }
  | { type: "transcribe"; id: number; audio: Float32Array }
  | { type: "visible"; visible: boolean };

/** The part of a `Worker` the engine uses — a fake in unit tests. */
export interface WorkerLike {
  postMessage(message: WorkerRequest, transfer?: Transferable[]): void;
  onmessage: ((ev: MessageEvent<WorkerResponse>) => void) | null;
  onerror: ((ev: ErrorEvent) => void) | null;
  terminate(): void;
}

export type { WhisperEngine, WhisperEngineError } from "./speech.types.js";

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
  /** The engine for one model and language. `choice.model` null: today's Whisper engine, which reads models.json itself. */
  createEngine: (choice: SpeechChoice) => WhisperEngine;
  /** `<modelUrl>models.json`, read once per page; null when it is missing or not valid. */
  readManifest: (modelUrl: string) => Promise<PageManifest | null>;
  /** The document language, for example "vi-VN"; "" when unset. */
  documentLang: () => string;
  now: () => number;
  document: Document;
}

import type { WhisperDtype, WhisperModelSpec } from "./models-manifest.types.js";
export type {
  ModelFileRef, ModelListEntry, ModelRuntime, ModelsManifest, RuntimeEngineEntry, WhisperModelSpec,
} from "./models-manifest.types.js";
export type { WhisperDtype };

/** The slice of Transformers.js the worker uses — a fake in unit tests. */
export interface TransformersLib {
  env: {
    allowRemoteModels: boolean;
    allowLocalModels: boolean;
    localModelPath: string;
    useCustomCache?: boolean;
    customCache?: { match(key: string): Promise<Response | undefined>; put(key: string, res: Response): Promise<void> };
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
  /** Loudness, 0 to 1. A change counts for the next sentence. */
  volume: number;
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
  /** The page's base address, to make the model and runtime folders absolute. */
  baseURI(): string;
  /** `<modelUrl>models.json`, read once per page; null when it is missing or not valid. A test may answer at once. */
  readManifest(modelUrl: string): PageManifest | null | Promise<PageManifest | null>;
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

export type {
  CaptureDeps, CaptureGraph, MicrophoneCapture, MicrophoneError, MicrophoneErrorCode, OpenSegment, SegmentEvent,
  Segmenter, SegmenterSettings, SpeechDetector, SpeechFrame, VadOrtLib, VadSession, VadWorkerLike,
  VadWorkerRequest, VadWorkerResponse,
} from "./capture.types.js";

/** The part of a ResizeObserver Live uses — a fake in unit tests. */
export interface ResizeObserverLike {
  observe(target: Element): void;
  disconnect(): void;
}
