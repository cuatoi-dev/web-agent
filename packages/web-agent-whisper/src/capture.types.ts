// Moved from types.ts unchanged (500-line limit). types.ts re-exports every name.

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
  | { type: "audio"; samples: Float32Array; sampleRate: number }
  | { type: "visible"; visible: boolean };

/** Speech detection worker -> page. */
export type VadWorkerResponse =
  | { type: "alive" }
  | { type: "step"; step: "start" }
  | { type: "ready" }
  | { type: "frame"; samples: Float32Array; score: number }
  | { type: "error"; message: string; stall?: boolean };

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
