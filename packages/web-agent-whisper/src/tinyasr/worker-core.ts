import { overallPercent } from "../audio-utils.js";
import { cachedFetch, createLaterQueue, readAll } from "../cached-fetch.js";
import type { CacheSlot } from "../kokoro.types.js";
import type { TinyasrExports, TinyasrRequest, TinyasrWorkerDeps } from "./tinyasr.types.js";
import { loadTinyasr, transcribeTinyasr } from "./wasm.js";

/** The browser cache of the TinyASR files. It keeps one copy of each file: the engine and each model. */
export const TINYASR_CACHE: CacheSlot = { name: "web-agent-whisper-tinyasr", perFile: true };
/** How much the engine prefers the host's words (the header's default is 1.5; 6 spoils other speech). */
export const WORD_WEIGHT = 3;

function message(e: unknown): string {
  return e instanceof Error ? e.message : String(e);
}

function fileName(url: string): string {
  return url.slice(url.lastIndexOf("/") + 1);
}

/** Builds the worker's message handler. Messages are handled one at a time, in arrival order. */
export function createTinyasrHandler(deps: TinyasrWorkerDeps): (msg: TinyasrRequest) => Promise<void> {
  let x: TinyasrExports | null = null;
  let models = 0;
  let language = "";
  let words = "";
  let loading: Promise<void> | null = null;
  let queue: Promise<void> = Promise.resolve();

  async function readVad(url: string, onBytes: (loaded: number, total: number) => void): Promise<Uint8Array<ArrayBuffer>> {
    const res = await deps.fetch(url);
    if (!res.ok || !res.body) throw new Error(`${fileName(url)}: HTTP ${res.status}`);
    return readAll(res.body, Number(res.headers.get("content-length") ?? "") || 0, deps, onBytes);
  }

  async function load(msg: Extract<TinyasrRequest, { type: "load" }>, later: (job: () => Promise<void>) => void): Promise<void> {
    for (const url of [msg.engineUrl, msg.modelUrl, msg.vadUrl]) deps.allow(url);
    const files = new Map<string, { loaded: number; total: number }>();
    const expected = ["engine", "model", "vad"] as const;
    let lastPct = -1;
    // every report is a sign of life for the page, also when the percent stays the same
    const onBytes = (file: string) => (loaded: number, total: number): void => {
      files.set(file, { loaded, total });
      lastPct = Math.max(lastPct < 0 ? 0 : lastPct, overallPercent(files, expected));
      deps.post({ type: "progress", pct: lastPct });
    };
    const cacheDeps = { ...deps, later };
    const [engine, packed, vad] = await Promise.all([
      cachedFetch(msg.engineUrl, msg.engineSha256, cacheDeps, onBytes("engine"), TINYASR_CACHE),
      cachedFetch(msg.modelUrl, msg.modelSha256, cacheDeps, onBytes("model"), TINYASR_CACHE),
      readVad(msg.vadUrl, onBytes("vad")),
    ]);
    deps.post({ type: "step", step: "unpack" });
    const asr = msg.modelUrl.endsWith(".gz") ? await deps.gunzip(packed) : packed;
    deps.post({ type: "step", step: "start" });
    const exports = await deps.instantiate(engine);
    const handle = loadTinyasr(exports, asr, vad);
    try {
      transcribeTinyasr(exports, handle, msg.language, new Float32Array(0), "", WORD_WEIGHT); // the engine's check of the language
    } catch (e) {
      exports.tinyasr_free(handle);
      throw e;
    }
    x = exports;
    models = handle;
    language = msg.language;
    words = msg.words;
  }

  function transcribe(msg: Extract<TinyasrRequest, { type: "transcribe" }>): void {
    if (!x) {
      deps.post({ type: "error", kind: "load", id: msg.id, message: "model not loaded" });
      return;
    }
    try {
      deps.post({ type: "result", id: msg.id, text: transcribeTinyasr(x, models, language, msg.audio, words, WORD_WEIGHT) });
    } catch (e) {
      const fatal = e instanceof WebAssembly.RuntimeError; // a trap: the engine's memory can no longer be trusted
      deps.post({ type: "error", kind: "infer", id: msg.id, message: message(e), ...(fatal ? { fatal: true } : {}) });
      if (fatal) deps.close();
    }
  }

  async function handle(msg: Exclude<TinyasrRequest, { type: "visible" }>): Promise<void> {
    if (msg.type === "load") {
      const writes = createLaterQueue();
      if (!loading) {
        loading = load(msg, (job) => writes.add(job)).catch((e: unknown) => {
          loading = null; // a later "load" tries again (Retry)
          throw e;
        });
      }
      try {
        await loading;
      } catch (e) {
        deps.post({ type: "error", kind: "load", message: message(e), ...(deps.stalled() ? { stall: true } : {}) });
        return;
      }
      deps.post({ type: "ready" });
      void writes.run(); // the cache writes: after "ready", in the background; a hang or an error changes nothing
      return;
    }
    transcribe(msg);
  }

  return (msg) => {
    if (msg.type === "visible") { // at once, not behind the load in the queue
      deps.setVisible(msg.visible);
      return Promise.resolve();
    }
    queue = queue.then(() => handle(msg));
    return queue;
  };
}
