import type {
  MicrophoneCapture,
  MicrophoneErrorCode,
  ResizeObserverLike,
  SpeechDetector,
  WhisperEngine,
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
  /** Dictation's Whisper engine, created on the first call and shared with Live. */
  engine(): WhisperEngine;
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
  isOn(sessionId: string): boolean;
  setOn(sessionId: string, on: boolean): void;
  /** How many times the user pressed the speaker button in this chat. */
  picks(sessionId: string): number;
}

/** Live's states, in the plan's words. */
export type LiveState = "off" | "starting" | "loading" | "silent" | "hearing";

/** One item of Live's queue, in spoken order. */
export type LiveQueueItem = { kind: "segment"; audio: Float32Array } | { kind: "break" };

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

/** One Live run, from a press to stop(). A run that is not the current one does nothing. */
export interface LiveRun {
  /** The chat Live started in. */
  sessionId: string;
  capture: MicrophoneCapture | null;
  detector: SpeechDetector | null;
  /** True once the microphone is open: stop() then restores the voice and dictation. */
  micOpen: boolean;
  unsubs: Array<() => void>;
  queue: LiveQueueItem[];
  working: boolean;
  /** Text was added since the last send. */
  spoken: boolean;
  /** The box text right after Live last added text or saw typing. */
  seen: string;
  /** Dictation's recording that Live finished; the queue waits for it first. */
  dictationDone: Promise<void>;
  /** The voice state before Live, and the press count then. */
  remembered: boolean;
  picksAtStart: number;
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
