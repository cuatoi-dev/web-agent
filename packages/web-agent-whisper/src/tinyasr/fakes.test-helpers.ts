import type { TinyasrExports } from "./tinyasr.types.js";

/**
 * A fake of the engine's exports, with a real memory. It counts live buffers, so a test can see that every
 * buffer is freed. `words` is what file_next returns after finish; `languages` are the codes file_new accepts.
 */
export function fakeTinyasr(o: { words?: { text: string; join?: boolean }[]; languages?: string[]; version?: number } = {}) {
  const memory = new WebAssembly.Memory({ initial: 4 });
  let top = 8;
  const live = new Map<number, number>();
  const pushed: number[] = [];
  const contexts: string[] = [];
  let finished = false;
  let served = false;
  let files = 0;
  const encoder = new TextEncoder();
  const read = (ptr: number): string => {
    const mem = new Uint8Array(memory.buffer);
    let end = ptr;
    while (mem[end] !== 0) end++;
    return new TextDecoder().decode(mem.subarray(ptr, end));
  };
  const write = (ptr: number, s: string): void => { new Uint8Array(memory.buffer).set(encoder.encode(`${s}\0`), ptr); };
  const alloc = (len: number): number => {
    const ptr = top;
    top += (len + 15) & ~7; // 8-byte aligned, as the engine's own allocator
    if (top > memory.buffer.byteLength) memory.grow(1);
    live.set(ptr, len);
    return ptr;
  };
  let result = 0;
  const x: TinyasrExports = {
    memory,
    tinyasr_version: () => o.version ?? 10,
    tinyasr_alloc: alloc,
    tinyasr_dealloc: (ptr, len) => { if (live.get(ptr) !== len) throw new Error(`bad free ${ptr}`); live.delete(ptr); },
    tinyasr_load: (asr, _asrLen, _vad, _vadLen, err) => {
      if (read(asr).startsWith("BAD")) { write(err, "not a tinyasr model file"); return 0; }
      return 77;
    },
    tinyasr_free: () => undefined,
    tinyasr_file_new: (_models, lang, _r, err) => {
      if (!(o.languages ?? ["vi"]).includes(read(lang))) { write(err, "this model does not have the language given"); return 0; }
      files++; finished = false; served = false;
      return 5;
    },
    tinyasr_file_set_context: (_file, title, _d, _r, score) => { contexts.push(`${read(title)}@${score}`); },
    tinyasr_file_push: (_file, _pcm, samples) => { pushed.push(samples); },
    tinyasr_file_finish: () => { finished = true; },
    tinyasr_file_next: () => {
      if (!finished || served) return 0;
      served = true;
      result = alloc(4096);
      write(result, JSON.stringify(o.words ?? []));
      live.delete(result); // the engine owns the result string
      return result;
    },
    tinyasr_file_free: () => { files--; },
  };
  return { x, live, pushed, contexts, openFiles: () => files };
}
