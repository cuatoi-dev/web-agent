import type { KokoroOrtLib } from "../kokoro.types.js";
import type {
  PocketGlobals, PocketRequest, PocketResponse, PocketWorkerLike, TinyVocaViApi, TinyVocaZhG2pApi,
  TinyVocaZhNormalizeApi,
} from "./pocket.types.js";
import { POCKET_INPUT_NAMES, POCKET_OUTPUT_NAMES } from "./text.js";

/** A fake Pocket worker that records every posted request and lets tests emit responses. */
export function pocketWorkerFactory() {
  const workers: Array<{
    posted: PocketRequest[];
    terminated: boolean;
    onmessage: ((ev: MessageEvent<PocketResponse>) => void) | null;
    onerror: ((ev: ErrorEvent) => void) | null;
    emit(msg: PocketResponse): void;
    speaks(): Array<Extract<PocketRequest, { type: "speak" }>>;
    postMessage(message: PocketRequest): void;
    terminate(): void;
  }> = [];
  function createWorker(): PocketWorkerLike {
    const w = {
      posted: [] as PocketRequest[],
      terminated: false,
      onmessage: null as ((ev: MessageEvent<PocketResponse>) => void) | null,
      onerror: null as ((ev: ErrorEvent) => void) | null,
      emit(msg: PocketResponse) {
        this.onmessage?.({ data: msg } as MessageEvent<PocketResponse>);
      },
      speaks() {
        return this.posted.filter((m): m is Extract<PocketRequest, { type: "speak" }> => m.type === "speak");
      },
      postMessage(message: PocketRequest) {
        this.posted.push(message);
      },
      terminate() {
        this.terminated = true;
      },
    };
    workers.push(w);
    return w;
  }
  return { workers, createWorker };
}

export function fakeOrt(over: {
  inputNames?: readonly string[];
  outputNames?: readonly string[];
  samples?: Float32Array;
  failRun?: string;
} = {}) {
  const fed: Array<Record<string, { type: string; data: unknown; dims: readonly number[] }>> = [];
  let released = false;
  const ort: KokoroOrtLib = {
    env: { wasm: {} },
    Tensor: class {
      constructor(readonly type: string, readonly data: unknown, readonly dims: readonly number[]) {}
    },
    InferenceSession: {
      create: () => Promise.resolve({
        inputNames: over.inputNames ?? POCKET_INPUT_NAMES,
        outputNames: over.outputNames ?? POCKET_OUTPUT_NAMES,
        run: (feeds) => {
          if (over.failRun) return Promise.reject(new Error(over.failRun));
          fed.push(feeds as Record<string, { type: string; data: unknown; dims: readonly number[] }>);
          return Promise.resolve({
            audio: { data: over.samples ?? new Float32Array([0.25, -0.25]) },
          });
        },
        release: () => {
          released = true;
          return Promise.resolve();
        },
      }),
    },
  };
  return { ort, fed, isReleased: () => released };
}

export function fakeViGlobals(over: {
  chunks?: (text: string) => string[];
  phonemeIds?: readonly number[];
} = {}) {
  const normalized: string[] = [];
  const lexicons: string[] = [];
  const viG2p: TinyVocaViApi = {
    normalizeText: (text) => {
      normalized.push(text);
      return text;
    },
    chunkText: (text) => (over.chunks ? over.chunks(text) : [text]),
    phonemize: () => {
      const ids = over.phonemeIds ?? [1, 10, 11, 2];
      return {
        phonemeIds: ids,
        toneIds: ids.map(() => 0),
        sylPos: ids.map(() => 1),
        stress: ids.map(() => 0),
      };
    },
    stressFeatures: (utt) => utt.phonemeIds.flatMap(() => [1, 0, 0]),
    setEnglishLexicon: (text) => {
      lexicons.push(text);
    },
  };
  const globals: PocketGlobals = { TinyVocaG2P: viG2p, TINYVOCA_EN: "cat=cát" };
  return { globals, normalized, lexicons };
}

export function fakeZhGlobals(over: {
  phonemeIds?: readonly number[];
} = {}) {
  const normalized: string[] = [];
  const zhNorm: TinyVocaZhNormalizeApi = {
    normalize: (text) => {
      normalized.push(text);
      return text;
    },
  };
  const zhG2p: TinyVocaZhG2pApi = {
    textToPhones: (text) => (text.trim() ? [["n", "i3"]] : []),
    tokensFromPhones: () => {
      const ids = over.phonemeIds ?? [1, 12, 13, 2];
      return {
        symbols: ids.map(String),
        phoneme_ids: ids,
        tone_ids: ids.map(() => 0),
        syl_pos: ids.map(() => 1),
        stress: ids.map(() => 0), // matches upstream tokensFromPhones() returning zeros
      };
    },
    syllablePositions: (s) => s.map(() => 1),
  };
  const globals: PocketGlobals = { TinyVocaZhNormalize: zhNorm, TinyVocaZhG2P: zhG2p };
  return { globals, normalized };
}
