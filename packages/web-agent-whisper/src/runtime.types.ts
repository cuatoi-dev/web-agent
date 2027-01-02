import type { ModelListEntry } from "./models-manifest.types.js";

/** One speech model of `models.json`: an entry of its `stt` list. */
export type SttModel = ModelListEntry;

/** What a runtime gets with each model. Every address is absolute. */
export interface RuntimeContext {
  /** Folder of `models.json`, ending in "/". The model's files are under `modelUrl + model.dir + "/"`. */
  modelUrl: string;
  /** The runtime's own files: the ONNX Runtime folder for "transformers", the engine file for "tinyasr". */
  runtimeUrl: string;
  /** sha256 of the file at `runtimeUrl`, from `runtimes` in `models.json`. null when `models.json` has none. */
  runtimeSha256: string | null;
  /** The Silero speech detection file that Live also uses. null when `models.json` names none. */
  vadUrl: string | null;
  /** The one language to listen in, for example "vi" or "zh-Hant". */
  language: string;
  /** The host's `words` option as given, for example product names. A runtime may cut or ignore them. */
  words: string[];
}

/** One speech model, ready to load. */
export interface SttEngine {
  /**
   * Loads every file. `onPercent` receives 0 to 100 while files arrive; `onStart` is called when the download
   * is over and the model starts. A failed load rejects; a later call tries again.
   */
  load(onPercent: (pct: number) => void, onStart?: () => void): Promise<void>;
  /** Mono 16 kHz samples in, the text out: "" when nothing was said. */
  transcribe(audio: Float32Array): Promise<string>;
  /** Frees the model and its worker. */
  dispose(): void;
}

/** The speech engine for the models of one `runtime` of `models.json`. */
export interface SttRuntime {
  /** The `runtime` value of the models it runs, for example "tinyasr". */
  id: string;
  createEngine(model: SttModel, ctx: RuntimeContext): SttEngine;
}

/** One voice model of `models.json`: an entry of its `tts` list. */
export type VoiceModel = ModelListEntry;

/** What a voice runtime gets with each model. Every address is absolute. */
export interface VoiceContext {
  /** Folder of `models.json`, ending in "/". The model's files are under `modelUrl + model.dir + "/"`. */
  modelUrl: string;
  /** The runtime's own files: the ONNX Runtime folder, ending in "/". */
  wasmUrl: string;
  /** The speaker within the model: the `kokoro.voice` option, or `voices[model.id].speaker`. */
  speaker?: string;
}

/** One voice model's speech, ready to load. */
export interface VoiceEngine {
  /** Loads every file. `onPercent` receives 0 to 100. A failed load rejects; a later call tries again. */
  load(onPercent: (pct: number) => void): Promise<void>;
  /** Makes the speech of one sentence. Resolves with mono samples and their sample rate. */
  make(
    sentence: string,
    options: { speed: number; signal: AbortSignal },
  ): Promise<{ samples: Float32Array; sampleRate: number }>;
  /** Frees the model and its worker. */
  dispose(): void;
}

/** The voice engine for the models of one `runtime` of `models.json`. */
export interface VoiceRuntime {
  /** The `runtime` value of the models it runs, for example "kitten" or "kokoro". */
  id: string;
  createVoice(model: VoiceModel, ctx: VoiceContext): VoiceEngine;
}
