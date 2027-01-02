import type { RuntimeContext, SttEngine, SttModel } from "../runtime.types.js";
import type { TinyasrWorkerLike } from "./tinyasr.types.js";
import { tidyTinyasrText, tinyasrWords } from "./text.js";
import { pageClock, stallError, watchLoad } from "../load-watchdog.js";
import type { LoadClock, LoadTry, WatchedLoad } from "../load-watchdog.js";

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

/** One TinyASR model in one language, in its own worker. A load that shows no sign of life gets one new worker. */
export function createTinyasrEngine(
  model: SttModel,
  ctx: RuntimeContext,
  createWorker: () => TinyasrWorkerLike = defaultCreateTinyasrWorker,
  clock: LoadClock = pageClock,
): SttEngine {
  let worker: TinyasrWorkerLike | null = null;
  let loaded = false;
  let loading: WatchedLoad | null = null;
  const percentListeners = new Set<(pct: number) => void>();
  const startListeners = new Set<() => void>();
  const pending = new Map<number, { resolve: (t: string) => void; reject: (e: Error) => void }>();
  let nextId = 1;

  function stop(reason: string): void {
    worker?.terminate();
    worker = null;
    loaded = false;
    for (const p of pending.values()) p.reject(new Error(reason));
    pending.clear();
  }

  /** One try: a new worker, the load message, and its answers. */
  function tryLoad(msg: ReturnType<typeof loadMessage>, alive: () => void): LoadTry {
    stop("the speech model starts again");
    const w = createWorker();
    worker = w;
    let settle!: { resolve: () => void; reject: (e: Error) => void };
    const done = new Promise<void>((resolve, reject) => {
      settle = { resolve, reject };
    });
    w.onmessage = (ev) => {
      if (worker !== w) return; // a late message of an ended worker
      const m = ev.data;
      if (m.type === "progress") {
        alive();
        for (const l of percentListeners) l(m.pct);
      } else if (m.type === "alive") {
        alive();
      } else if (m.type === "step") {
        alive();
        for (const l of startListeners) l();
      } else if (m.type === "ready") {
        loaded = true;
        settle.resolve();
      } else if (m.type === "result") {
        pending.get(m.id)?.resolve(tidyTinyasrText(m.text));
        pending.delete(m.id);
      } else if (m.fatal) {
        stop(m.message); // the worker closed itself: the next call loads again
      } else if (m.id !== undefined) {
        pending.get(m.id)?.reject(new Error(m.message));
        pending.delete(m.id);
      } else {
        settle.reject(m.stall ? stallError(m.message) : new Error(m.message));
      }
    };
    w.onerror = (ev) => {
      ev.preventDefault(); // handled here: not an uncaught error as well
      if (worker !== w) return;
      const reason = ev.message || "worker failed";
      if (loaded) stop(reason);
      else settle.reject(new Error(reason));
    };
    w.postMessage(msg);
    return {
      done,
      end() {
        if (worker === w) stop("the speech model starts again");
      },
      visibility(visible) {
        if (worker === w) w.postMessage({ type: "visible", visible });
      },
    };
  }

  const engine: SttEngine = {
    load(onPercent, onStart) {
      if (loaded && worker) return Promise.resolve();
      percentListeners.add(onPercent);
      if (onStart) startListeners.add(onStart);
      if (loading) return loading.promise;
      let msg: ReturnType<typeof loadMessage>;
      try {
        msg = loadMessage(model, ctx);
      } catch (e) {
        percentListeners.clear();
        startListeners.clear();
        return Promise.reject(e instanceof Error ? e : new Error(String(e)));
      }
      const l = watchLoad((alive) => tryLoad(msg, alive), clock);
      loading = l;
      const end = (): void => {
        if (loading === l) loading = null;
        percentListeners.clear();
        startListeners.clear();
      };
      l.promise.then(() => {
        end();
        // the percent listeners hear 100 only from the caller: the engine reports the file percent
      }, end);
      return l.promise;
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
      startListeners.clear();
      l?.cancel("disposed");
      stop("disposed");
    },
  };
  return engine;
}
