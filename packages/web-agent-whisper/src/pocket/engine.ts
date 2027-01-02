import type { VoiceContext, VoiceEngine, VoiceModel } from "../runtime.types.js";
import type { PocketFileRef, PocketRequest, PocketResponse, PocketWorkerLike } from "./pocket.types.js";
import { DEFAULT_SPEAKERS, detectPocketLanguage } from "./text.js";

export { DEFAULT_SPEAKERS };

/** The Pocket worker. `new URL("./worker.js", import.meta.url)` is the webpack 5 worker pattern. */
export function defaultCreatePocketWorker(): PocketWorkerLike {
  return new Worker(new URL("./worker.js", import.meta.url), { type: "module" });
}

/** Builds the load message, or throws if `models.json` is missing a required file or language. */
function loadMessage(model: VoiceModel, ctx: VoiceContext): Extract<PocketRequest, { type: "load" }> {
  const language = detectPocketLanguage(model.languages);
  if (!model.files.model) throw new Error(`models.json: the voice model "${model.id}" has no file "model"`);
  if (!model.files.g2p) throw new Error(`models.json: the voice model "${model.id}" has no file "g2p"`);
  if (language === "zh" && !model.files.normalize) {
    throw new Error(`models.json: the voice model "${model.id}" has no file "normalize"`);
  }
  const files: Record<string, PocketFileRef> = {};
  for (const [role, f] of Object.entries(model.files)) files[role] = { path: f.path, sha256: f.sha256 };
  return {
    type: "load",
    modelUrl: ctx.modelUrl,
    wasmUrl: ctx.wasmUrl,
    dir: model.dir,
    language,
    files,
    speaker: ctx.speaker ?? DEFAULT_SPEAKERS[language],
  };
}

/** One Pocket Voices model (Vietnamese or Chinese) in its own worker. */
export function createPocketEngine(
  model: VoiceModel,
  ctx: VoiceContext,
  createWorker: () => PocketWorkerLike = defaultCreatePocketWorker,
): VoiceEngine {
  let worker: PocketWorkerLike | null = null;
  let loaded = false;
  let loading: { promise: Promise<void>; resolve: () => void; reject: (e: Error) => void } | null = null;
  const percentListeners = new Set<(pct: number) => void>();
  const pending = new Map<
    number,
    { resolve: (a: { samples: Float32Array; sampleRate: number }) => void; reject: (e: Error) => void }
  >();
  let nextId = 1;

  function stop(reason: string): void {
    worker?.terminate();
    worker = null;
    loaded = false;
    for (const p of pending.values()) p.reject(new Error(reason));
    pending.clear();
  }

  function fail(reason: string): void {
    const l = loading;
    loading = null;
    stop(reason);
    l?.reject(new Error(reason));
  }

  function onMessage(msg: PocketResponse): void {
    if (msg.type === "progress") {
      const pct = msg.total > 0 ? Math.min(100, Math.floor((msg.loaded / msg.total) * 100)) : 0;
      for (const l of percentListeners) l(pct);
    } else if (msg.type === "ready") {
      loaded = true;
      for (const l of percentListeners) l(100);
      percentListeners.clear();
      loading?.resolve();
      loading = null;
    } else if (msg.type === "audio") {
      const p = pending.get(msg.id);
      pending.delete(msg.id);
      p?.resolve({ samples: msg.samples, sampleRate: msg.sampleRate });
    } else if (msg.id !== undefined) {
      const p = pending.get(msg.id);
      pending.delete(msg.id);
      p?.reject(new Error(msg.message));
    } else {
      fail(msg.message);
    }
  }

  function start(): PocketWorkerLike {
    const w = createWorker();
    w.onmessage = (ev) => onMessage(ev.data);
    w.onerror = (ev) => {
      ev.preventDefault(); // handled here: not an uncaught error as well
      fail(ev.message || "worker failed");
    };
    worker = w;
    return w;
  }

  const engine: VoiceEngine = {
    load(onPercent) {
      if (loaded) return Promise.resolve();
      percentListeners.add(onPercent);
      if (loading) return loading.promise;
      let msg: ReturnType<typeof loadMessage>;
      try {
        msg = loadMessage(model, ctx);
      } catch (e) {
        percentListeners.clear();
        return Promise.reject(e instanceof Error ? e : new Error(String(e)));
      }
      let resolve!: () => void;
      let reject!: (e: Error) => void;
      const promise = new Promise<void>((res, rej) => {
        resolve = res;
        reject = rej;
      });
      loading = { promise, resolve, reject };
      (worker ?? start()).postMessage(msg);
      return promise;
    },
    async make(sentence, { speed, signal }) {
      if (signal.aborted) throw new Error("aborted");
      await engine.load(() => undefined);
      const w = worker;
      if (!w) throw new Error("disposed");
      const id = nextId++;
      return new Promise((resolve, reject) => {
        const onAbort = (): void => {
          const p = pending.get(id);
          if (!p) return;
          pending.delete(id);
          p.reject(new Error("aborted")); // the worker's late answer is ignored
        };
        if (signal.aborted) {
          reject(new Error("aborted"));
          return;
        }
        signal.addEventListener("abort", onAbort, { once: true });
        pending.set(id, {
          resolve: (a) => {
            signal.removeEventListener("abort", onAbort);
            resolve(a);
          },
          reject: (e) => {
            signal.removeEventListener("abort", onAbort);
            reject(e);
          },
        });
        w.postMessage({ type: "speak", id, text: sentence, speed });
      });
    },
    dispose() {
      const l = loading;
      loading = null;
      percentListeners.clear();
      stop("disposed");
      l?.reject(new Error("disposed"));
    },
  };
  return engine;
}
