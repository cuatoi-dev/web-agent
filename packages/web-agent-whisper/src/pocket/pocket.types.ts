import type { CachedFetchDeps, KokoroOrtLib, KokoroOrtSession } from "../kokoro.types.js";

/** The two Pocket Voices languages supported by this runtime. */
export type PocketLanguage = "vi" | "zh";

/** One file entry from `models.json`: path and lower-case hex sha256. */
export interface PocketFileRef {
  path: string;
  sha256: string;
}

/** Page to Pocket worker. Addresses are absolute. */
export type PocketRequest =
  | {
      type: "load";
      /** Folder of `models.json`, ending in "/". */
      modelUrl: string;
      /** Folder of the ONNX Runtime files, ending in "/". */
      wasmUrl: string;
      /** The model's folder under `modelUrl`, for example "pocket-vi". */
      dir: string;
      /** The language pipeline of this model: "vi" or "zh". */
      language: PocketLanguage;
      /** `files` of the model's `tts` entry: role -> path and sha256, relative to `modelUrl + dir + "/"`. */
      files: Record<string, PocketFileRef>;
      /** Speaker name: "female"/"male" for vi, "female-2"/"male-1" for zh. */
      speaker: string;
    }
  | { type: "speak"; id: number; text: string; speed: number }
  | { type: "visible"; visible: boolean };

/** Pocket worker to page. */
export type PocketResponse =
  | { type: "progress"; loaded: number; total: number }
  | { type: "alive" }
  | { type: "step"; step: "unpack" | "start" }
  | { type: "ready"; speaker: string }
  | { type: "audio"; id: number; samples: Float32Array; sampleRate: number }
  | { type: "error"; kind: "load" | "speak"; id?: number; message: string; stall?: boolean };

/** The part of a Worker the page uses — a fake in unit tests. */
export interface PocketWorkerLike {
  postMessage(message: PocketRequest, transfer?: Transferable[]): void;
  onmessage: ((ev: MessageEvent<PocketResponse>) => void) | null;
  onerror: ((ev: ErrorEvent) => void) | null;
  terminate(): void;
}

/** One phonemized Vietnamese utterance from `TinyVocaG2P.phonemize`. */
export interface TinyVocaViUtterance {
  phonemeIds: readonly number[];
  toneIds: readonly number[];
  sylPos: readonly number[];
  stress: readonly number[];
}

/** The global API published by `pocket-vi`'s `g2p.js`. */
export interface TinyVocaViApi {
  normalizeText(text: string): string;
  chunkText(text: string): string[];
  phonemize(text: string): TinyVocaViUtterance;
  stressFeatures(utt: TinyVocaViUtterance, amount?: number): number[];
  setEnglishLexicon(text: string): void;
}

/** The global API published by `pocket-zh`'s `normalize.js`. */
export interface TinyVocaZhNormalizeApi {
  normalize(text: string): string;
}

/** One tokenized Chinese utterance from `TinyVocaZhG2P.tokensFromPhones`. */
export interface TinyVocaZhUtterance {
  symbols: readonly string[];
  phoneme_ids: readonly number[];
  tone_ids: readonly number[];
  syl_pos: readonly number[];
  stress: readonly number[];
}

/** The global API published by `pocket-zh`'s `g2p.js`. */
export interface TinyVocaZhG2pApi {
  textToPhones(text: string): Array<string | string[]>;
  tokensFromPhones(items: Array<string | string[]>, normalizedText?: string): TinyVocaZhUtterance;
  syllablePositions(symbols: readonly string[]): number[];
}

/** The globals the Pocket text-rule scripts attach when imported. */
export interface PocketGlobals {
  TinyVocaG2P?: TinyVocaViApi;
  TINYVOCA_EN?: string;
  TinyVocaZhNormalize?: TinyVocaZhNormalizeApi;
  TinyVocaZhG2P?: TinyVocaZhG2pApi;
}

/** What the Pocket worker's handler needs — fakes in unit tests. */
export interface PocketWorkerDeps extends Omit<CachedFetchDeps, "later"> {
  /** Loads ONNX Runtime Web by dynamic import after the fetch guard is set. */
  loadOrt(): Promise<KokoroOrtLib>;
  /** Executes a sha256-checked own-server text-rule module via `import()`. */
  importScript(url: string): Promise<void>;
  /** Reads the globals attached by the imported text-rule scripts. */
  getGlobals(): PocketGlobals;
  post(message: PocketResponse, transfer?: Transferable[]): void;
  /** The fetch guard: allow the origin of this address. */
  allow(address: string): void;
  stalled(): boolean;
  setVisible(visible: boolean): void;
}

/** Loaded ONNX session and text-rule globals inside the Pocket worker. */
export type LoadedPocket =
  | {
      language: "vi";
      speaker: string;
      voiceId: number;
      ort: KokoroOrtLib;
      session: KokoroOrtSession;
      viG2p: TinyVocaViApi;
    }
  | {
      language: "zh";
      speaker: string;
      voiceId: number;
      ort: KokoroOrtLib;
      session: KokoroOrtSession;
      zhNorm: TinyVocaZhNormalizeApi;
      zhG2p: TinyVocaZhG2pApi;
    };
