import type { CachedFetchDeps, KokoroOrtLib, KokoroTensorLike } from "../kokoro.types.js";

/** Page to Kitten worker. Addresses are absolute. */
export type KittenRequest =
  | {
      type: "load";
      /** Folder of `models.json`, ending in "/". */
      modelUrl: string;
      /** Folder of the ONNX Runtime files, ending in "/". */
      wasmUrl: string;
      /** The model's folder under `modelUrl`, for example "kitten-nano-en". */
      dir: string;
      /** `files` of the model's `tts` entry: role -> path and sha256, relative to `modelUrl + dir + "/"`. */
      files: Record<string, { path: string; sha256: string }>;
      /** A voice of `voices_en.npz`, for example "serena". */
      speaker: string;
    }
  | { type: "speak"; id: number; text: string; speed: number }
  | { type: "visible"; visible: boolean };

/** Kitten worker to page. */
export type KittenResponse =
  | { type: "progress"; loaded: number; total: number }
  | { type: "alive" }
  | { type: "step"; step: "unpack" | "start" }
  | { type: "ready"; speaker: string }
  | { type: "audio"; id: number; samples: Float32Array; sampleRate: number }
  | { type: "error"; kind: "load" | "speak"; id?: number; message: string; stall?: boolean };

/** The part of a Worker the page uses — a fake in unit tests. */
export interface KittenWorkerLike {
  postMessage(message: KittenRequest, transfer?: Transferable[]): void;
  onmessage: ((ev: MessageEvent<KittenResponse>) => void) | null;
  onerror: ((ev: ErrorEvent) => void) | null;
  terminate(): void;
}

/** What the Kitten model function of kokoro-js receives. */
export interface KittenModelInputs {
  input_ids: KokoroTensorLike;
  speed: KokoroTensorLike;
}

/** The model function kokoro-js calls: `{ waveform }`. */
export type KittenModelFn = (inputs: KittenModelInputs) => Promise<{ waveform: KokoroTensorLike }>;

/** The part of kokoro-js's KokoroTTS the Kitten worker uses. */
export interface KittenTtsLike {
  readonly voices: Readonly<Record<string, unknown>>;
  generate(text: string, options: { voice: string; speed: number }): Promise<{ audio: Float32Array; sampling_rate: number }>;
  /** Replaced on the instance: kokoro-js reads a Kokoro voice file here, and Kitten's voice rows are its own. */
  generate_from_ids(
    ids: KokoroTensorLike,
    options?: { voice?: string; speed?: number },
  ): Promise<{ audio: Float32Array; sampling_rate: number }>;
}

/** A loaded Hugging Face tokenizer: phonemes in, tensor out. */
export type KittenTokenizerFn = (text: string, options?: { truncation?: boolean }) => { input_ids: KokoroTensorLike };

export type KittenTtsCtor = new (model: KittenModelFn, tokenizer: KittenTokenizerFn) => KittenTtsLike;

/** The slice of Transformers.js the Kitten worker uses — a fake in unit tests. */
export interface KittenTransformersLib {
  env: {
    allowRemoteModels: boolean;
    allowLocalModels: boolean;
    localModelPath: string;
    useCustomCache?: boolean;
    customCache?: { match(key: string): Promise<Response | undefined>; put(key: string, res: Response): Promise<void> };
    backends: { onnx: { wasm?: { wasmPaths?: unknown } } };
  };
  AutoTokenizer: { from_pretrained(modelId: string): Promise<KittenTokenizerFn> };
}

/** The three libraries and the inflater the Kitten worker loads by import(). */
export interface KittenLibs {
  transformers: KittenTransformersLib;
  ort: KokoroOrtLib;
  KokoroTTS: KittenTtsCtor;
  /** Inflates a deflated zip entry of `voices_en.npz`. */
  inflate: (data: Uint8Array) => Promise<Uint8Array>;
}

/** What the Kitten worker's handler needs — fakes in unit tests. */
export interface KittenWorkerDeps extends Omit<CachedFetchDeps, "later"> {
  loadLibs(): Promise<KittenLibs>;
  post(message: KittenResponse, transfer?: Transferable[]): void;
  /** The fetch guard: allow the origin of this address. */
  allow(address: string): void;
  stalled(): boolean;
  setVisible(visible: boolean): void;
}

/** The voices of `voices_en.npz`: name -> 510 rows of 256 float32. */
export type KittenVoices = Record<string, Float32Array>;
