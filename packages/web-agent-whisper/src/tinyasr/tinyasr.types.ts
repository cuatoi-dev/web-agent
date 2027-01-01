import type { CachedFetchDeps } from "../kokoro.types.js";

/** Page to TinyASR worker. Addresses are absolute. */
export type TinyasrRequest =
  | {
      type: "load";
      engineUrl: string;
      engineSha256: string;
      modelUrl: string;
      modelSha256: string;
      vadUrl: string;
      language: string;
      /** One term per line, or "". */
      words: string;
    }
  | { type: "transcribe"; id: number; audio: Float32Array };

/** TinyASR worker to page. `fatal`: the engine trapped; the worker closes itself after this message. */
export type TinyasrResponse =
  | { type: "progress"; pct: number }
  | { type: "ready" }
  | { type: "result"; id: number; text: string }
  | { type: "error"; kind: "load" | "infer"; id?: number; message: string; fatal?: boolean };

/** The part of a Worker the page uses. A fake in the tests. */
export interface TinyasrWorkerLike {
  postMessage(message: TinyasrRequest, transfer?: Transferable[]): void;
  onmessage: ((ev: MessageEvent<TinyasrResponse>) => void) | null;
  onerror: ((ev: ErrorEvent) => void) | null;
  terminate(): void;
}

/** The exports of tinyasr.wasm that this code uses. Pointers are offsets into `memory`. */
export interface TinyasrExports {
  memory: WebAssembly.Memory;
  tinyasr_version(): number;
  tinyasr_alloc(len: number): number;
  tinyasr_dealloc(ptr: number, len: number): void;
  tinyasr_load(asr: number, asrLen: number, vad: number, vadLen: number, err: number, errLen: number): number;
  tinyasr_free(models: number): void;
  tinyasr_file_new(models: number, lang: number, reserved: number, err: number, errLen: number): number;
  tinyasr_file_set_context(file: number, title: number, description: number, reserved: number, score: number): void;
  tinyasr_file_push(file: number, pcm: number, samples: number): void;
  tinyasr_file_finish(file: number): void;
  tinyasr_file_next(file: number): number;
  tinyasr_file_free(file: number): void;
}

/** One word of a result: `join` means no space before it (Chinese). */
export interface TinyasrWord {
  text: string;
  join?: boolean;
}

export interface TinyasrWorkerDeps extends CachedFetchDeps {
  post(msg: TinyasrResponse): void;
  /** The fetch guard: allow the origin of this address. */
  allow(address: string): void;
  gunzip(bytes: Uint8Array<ArrayBuffer>): Promise<Uint8Array<ArrayBuffer>>;
  instantiate(bytes: Uint8Array<ArrayBuffer>): Promise<TinyasrExports>;
  /** Ends the worker, after an engine trap. */
  close(): void;
}
