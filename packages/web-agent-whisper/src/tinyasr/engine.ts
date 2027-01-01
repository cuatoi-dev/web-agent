import type { RuntimeContext, SttEngine, SttModel } from "../runtime.types.js";
import type { TinyasrResponse, TinyasrWorkerLike } from "./tinyasr.types.js";
import { tidyTinyasrText, tinyasrWords } from "./text.js";

/** At most this many of the host's words reach the engine: about 43 made it write the list itself. */
export const MAX_WORDS = 20;

/** The TinyASR worker. `new URL("./worker.js", import.meta.url)` is the webpack 5 worker pattern. */
export function defaultCreateTinyasrWorker(): TinyasrWorkerLike {
  return new Worker(new URL("./worker.js", import.meta.url), { type: "module" });
}

/** The fields `load` needs, or the reason it cannot start. */
function loadMessage(model: SttModel, ctx: RuntimeContext) {
  const file = model.files.model;
  if (!file) throw new Error(`models.json: the speech model "${model.id}" has no file "model"`);
  if (!ctx.runtimeSha256) throw new Error("models.json has no runtimes.tinyasr; run web-agent-whisper copy-assets");
  if (!ctx.vadUrl) throw new Error("models.json has no vad file; run web-agent-whisper copy-assets");
  return {
    type: "load" as const,
    engineUrl: ctx.runtimeUrl,
    engineSha256: ctx.runtimeSha256,
    modelUrl: `${ctx.modelUrl}${model.dir}/${file.path}`,
    modelSha256: file.sha256,
    vadUrl: ctx.vadUrl,
    language: ctx.language,
    words: tinyasrWords(ctx.words, MAX_WORDS),
  };
}

/** One TinyASR model in one language, in its own worker. */
export function createTinyasrEngine(
  model: SttModel,
  ctx: RuntimeContext,
  createWorker: () => TinyasrWorkerLike = defaultCreateTinyasrWorker,
): SttEngine {
  let worker: TinyasrWorkerLike | null = null;
  let loaded = false;
  let loading: { promise: Promise<void>; resolve: () => void; reject: (e: Error) => void } | null = null;
  const percentListeners = new Set<(pct: number) => void>();
  const pending = new Map<number, { resolve: (t: string) => void; reject: (e: Error) => void }>();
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

  function onMessage(msg: TinyasrResponse): void {
    if (msg.type === "progress") {
      for (const l of percentListeners) l(msg.pct);
    } else if (msg.type === "ready") {
      loaded = true;
      for (const l of percentListeners) l(100);
      percentListeners.clear();
      loading?.resolve();
      loading = null;
    } else if (msg.type === "result") {
      pending.get(msg.id)?.resolve(tidyTinyasrText(msg.text));
      pending.delete(msg.id);
    } else if (msg.fatal) {
      fail(msg.message); // the worker closed itself: the next call loads again
    } else if (msg.id !== undefined) {
      pending.get(msg.id)?.reject(new Error(msg.message));
      pending.delete(msg.id);
    } else {
      fail(msg.message);
    }
  }

  function start(): TinyasrWorkerLike {
    const w = createWorker();
    w.onmessage = (ev) => onMessage(ev.data);
    w.onerror = (ev) => {
      ev.preventDefault(); // handled here: not an uncaught error as well
      fail(ev.message || "worker failed");
    };
    worker = w;
    return w;
  }

  const engine: SttEngine = {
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
    async transcribe(audio) {
      await engine.load(() => undefined);
      const w = worker;
      if (!w) throw new Error("disposed");
      const id = nextId++;
      const copy = audio.slice(); // the caller's array survives for Retry
      return new Promise<string>((resolve, reject) => {
        pending.set(id, { resolve, reject });
        w.postMessage({ type: "transcribe", id, audio: copy }, [copy.buffer]);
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
