import type { SpeechEngines } from "./speech.types.js";
import type {
  MicrophoneCapture,
  MicrophoneErrorCode,
  ResizeObserverLike,
  SpeechDetector,
} from "./types.js";

// ---- live mode (internal, not exported from index.ts) ----

/** What Live needs from the dictation provider. Registered in `links.ts`. */
export interface DictationLink {
  /** The "not supported" tooltip, or null when dictation works on this page. */
  unsupported(): string | null;
  /** Folder of `models.json` and the model files, ending in "/". */
  modelUrl: string;
  /** Folder of the ONNX Runtime files, ending in "/". */
  wasmUrl: string;
  /** Dictation's speech engine, created on the first call and shared with Live. */
  engine(): SpeechEngines;
  /** True while dictation opens its microphone or records. */
  isRecording(): boolean;
  /** Ends dictation's recording as its Stop button does. Resolves when its text is in the box. */
  finishRecording(): Promise<void>;
  /** true disables the dictation button; false enables it again. */
  setBlocked(blocked: boolean): void;
  /** Shows dictation's own microphone message. Does not end a transcription that is running. */
  showMicError(code: MicrophoneErrorCode): void;
  /** Shows "Speech model failed to load." with Retry. Retry calls `onRetry` once. */
  showLoadError(onRetry: () => void): void;
  /** Removes the message that dictation shows, if any. */
  clearError(): void;
}

/** What Live needs from the agent voice. Registered in `links.ts`. */
export interface VoiceLink {
  /**
   * Turns the voice on for the time of Live. The user's saved choice does not change.
   * `remind`: Live has instructions (`prompt` is not ""), so the Live reminder is on. Default false.
   */
  hold(sessionId: string, remind?: boolean): void;
  /** Live ended: the user's choice counts again. */
  release(sessionId: string): void;
}

/** Live's states, in the plan's words. */
export type LiveState = "off" | "starting" | "loading" | "silent" | "hearing";

/** What Live needs from the browser and the other providers — fakes in unit tests. */
export interface LiveDeps {
  dictation: DictationLink;
  voice: VoiceLink;
  startCapture(): Promise<MicrophoneCapture>;
  createDetector(): SpeechDetector;
  /** Starts loading the speech model. Resolves when it is ready. */
  loadSpeech(): Promise<void>;
  /** The speech model's load percent, 0-100. */
  speechPercent(): number;
  onSpeechProgress(listener: (pct: number) => void): () => void;
  /** The only call that turns audio into text. Resolves to clean text, "" when nothing was said. */
  transcribe(audio: Float32Array): Promise<string>;
  createResizeObserver(callback: () => void): ResizeObserverLike;
  /** True when the element is in the document and has a layout box. */
  hasBox(el: HTMLElement): boolean;
  document: Document;
}

/** One pending or running transcription request for a part. */
export interface LiveRequest {
  audio: Float32Array;
  start: number;
  end: number;
  speechEnd: number;
  /** Voiced spans as [start, end] samples in the original sound. */
  speech: Array<[number, number]>;
  final: boolean;
}

/** One contiguous slice of a spoken message. */
export interface LivePart {
  segId: number;
  start: number;
  shown: string;
  shownEnd: number;
  requestedSpeechEnd: number;
  final: boolean;
  pending: LiveRequest | null;
  split: { at: number; next: LivePart } | null;
}

/** One spoken message, made of one or more parts in spoken order. */
export interface LiveMessage {
  parts: LivePart[];
  partBySegId: Map<number, LivePart>;
  closed: boolean;
  done: boolean;
  spoken: boolean;
  lastFailed: boolean;
  waitingRecheck: boolean;
}

/** The single transcription currently in flight. */
export interface LiveRunning {
  message: LiveMessage;
  part: LivePart;
  req: LiveRequest;
}

/** One Live run, from a press to stop(). A run that is not the current one does nothing. */
export interface LiveRun {
  /** The chat Live started in. */
  sessionId: string;
  capture: MicrophoneCapture | null;
  detector: SpeechDetector | null;
  /** True once the microphone is open: stop() then restores the voice and dictation. */
  micOpen: boolean;
  unsubs: Array<() => void>;
  messages: LiveMessage[];
  bySegmentPart: Map<number, LiveMessage>;
  running: LiveRunning | null;
  working: boolean;
  /** Set when a waiting-recheck message is merged into upcoming speech. */
  carriedSpoken: boolean;
  /** The box text right after Live last wrote text, submitted, or saw typing. */
  seen: string;
  /** Dictation's recording that Live finished; the queue waits for it first. */
  dictationDone: Promise<void>;
  /** Resolves when model loading finishes, fails (after stop), or Live stops. */
  loadDone: Promise<void>;
  resolveLoad: () => void;

  /** The last frame was voiced (the segmenter's rule). */
  voiced: boolean;
  /** The button shows "hearing". */
  hearing: boolean;
  /** Unvoiced samples since the last voiced frame. */
  silentSamples: number;
  /** Samples since "hearing" began. */
  hearingSamples: number;
  /** The `{time}` text last shown. */
  shownTime: string;
  idleTimer: ReturnType<typeof setTimeout> | null;
  recheckTimer: ReturnType<typeof setTimeout> | null;
  observer: ResizeObserverLike | null;
}

/** The Live button and the function that draws a state on it. */
export interface LiveButtonParts {
  root: HTMLButtonElement;
  paint(state: LiveState, pct: number): void;
}
