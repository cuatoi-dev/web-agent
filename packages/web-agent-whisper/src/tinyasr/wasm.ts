// Our own calls into the TinyASR engine, written from the public header include/tinyasr.h
// (dkaraush/tinyasr, commit 388ffb2eb7d3ba39d9c6b39272f2d6a47b1dc454). Strings are UTF-8 with a 0 at the end.
import type { TinyasrExports, TinyasrWord } from "./tinyasr.types.js";

/** The engine version this code was written for: `tinyasr_version()`. */
export const TINYASR_VERSION = 10;
const ERROR_BYTES = 512;
/** Samples per push: 1 s at 16 kHz. */
const CHUNK = 16000;

const encoder = new TextEncoder();
const decoder = new TextDecoder();

/** The engine's only import is `env.now`, a clock in milliseconds. */
export async function instantiateTinyasr(bytes: Uint8Array<ArrayBuffer>, now: () => number): Promise<TinyasrExports> {
  const { instance } = await WebAssembly.instantiate(bytes, { env: { now } });
  return instance.exports as unknown as TinyasrExports;
}

function readString(x: TinyasrExports, ptr: number): string {
  const mem = new Uint8Array(x.memory.buffer);
  let end = ptr;
  while (mem[end] !== 0) end++;
  return decoder.decode(mem.subarray(ptr, end));
}

/** Copies `bytes` into the engine's memory. Free the returned [ptr, len] with tinyasr_dealloc. */
function put(x: TinyasrExports, bytes: Uint8Array): [number, number] {
  const len = Math.max(1, bytes.byteLength);
  const ptr = x.tinyasr_alloc(len);
  if (ptr === 0) throw new Error("tinyasr: out of memory");
  new Uint8Array(x.memory.buffer, ptr, bytes.byteLength).set(bytes);
  return [ptr, len];
}

function putString(x: TinyasrExports, s: string): [number, number] {
  return put(x, encoder.encode(`${s}\0`));
}

/** Loads the speech model and Silero. The engine copies both, so the bytes are freed here. Returns the models handle. */
export function loadTinyasr(x: TinyasrExports, asr: Uint8Array, vad: Uint8Array): number {
  const version = x.tinyasr_version();
  if (version !== TINYASR_VERSION) throw new Error(`tinyasr engine version ${version}, expected ${TINYASR_VERSION}`);
  const held: [number, number][] = [];
  try {
    const a = put(x, asr);
    held.push(a);
    const v = put(x, vad);
    held.push(v);
    const err = put(x, new Uint8Array(ERROR_BYTES));
    held.push(err);
    const models = x.tinyasr_load(a[0], asr.byteLength, v[0], vad.byteLength, err[0], ERROR_BYTES);
    if (models === 0) throw new Error(`tinyasr_load: ${readString(x, err[0]) || "failed"}`);
    return models;
  } finally {
    for (const [ptr, len] of held) x.tinyasr_dealloc(ptr, len);
  }
}

/**
 * One recording in one language. `words`: one term per line, or "" for none. Returns the words of the result,
 * joined as the engine says: a space before each word, none before a `join` word. Every buffer is freed.
 */
export function transcribeTinyasr(
  x: TinyasrExports,
  models: number,
  language: string,
  audio: Float32Array,
  words: string,
  weight: number,
): string {
  const held: [number, number][] = [];
  let file = 0;
  try {
    const lang = putString(x, language);
    held.push(lang);
    const err = put(x, new Uint8Array(ERROR_BYTES));
    held.push(err);
    file = x.tinyasr_file_new(models, lang[0], 0, err[0], ERROR_BYTES);
    if (file === 0) throw new Error(`tinyasr_file_new: ${readString(x, err[0]) || "failed"}`);
    if (words !== "") {
      const title = putString(x, words);
      held.push(title);
      x.tinyasr_file_set_context(file, title[0], 0, 0, weight);
    }
    const pcm = x.tinyasr_alloc(CHUNK * 4);
    if (pcm === 0) throw new Error("tinyasr: out of memory");
    held.push([pcm, CHUNK * 4]);
    const pieces: string[] = [];
    const drain = (): void => {
      for (let r = x.tinyasr_file_next(file); r !== 0; r = x.tinyasr_file_next(file)) {
        for (const w of JSON.parse(readString(x, r)) as TinyasrWord[]) {
          pieces.push(pieces.length === 0 || w.join ? w.text : ` ${w.text}`);
        }
      }
    };
    for (let i = 0; i < audio.length; i += CHUNK) {
      const part = audio.subarray(i, Math.min(i + CHUNK, audio.length));
      new Float32Array(x.memory.buffer, pcm, part.length).set(part); // the memory may grow: a new view each time
      x.tinyasr_file_push(file, pcm, part.length);
      drain();
    }
    x.tinyasr_file_finish(file);
    drain();
    return pieces.join("");
  } finally {
    if (file !== 0) x.tinyasr_file_free(file);
    for (const [ptr, len] of held) x.tinyasr_dealloc(ptr, len);
  }
}
