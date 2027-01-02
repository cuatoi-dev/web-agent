import type { WhisperModelSpec } from "./models-manifest.types.js";
import { pageClock, watchLoad } from "./load-watchdog.js";
import type { LoadClock, LoadTry, WatchedLoad } from "./load-watchdog.js";
import type { WhisperEngine, WhisperEngineError, WorkerLike, WorkerRequest } from "./types.js";

function engineError(kind: "load" | "infer", message: string, stall?: boolean): WhisperEngineError {
  return Object.assign(new Error(message), stall ? { kind, stall: true } : { kind });
}

/** The default worker. `new URL("./worker.js", import.meta.url)` is the webpack 5 worker pattern; it resolves next to the built `dist/engine.js`. */
export function defaultCreateWorker(): WorkerLike {
  return new Worker(new URL("./worker.js", import.meta.url), { type: "module" });
}

export function createWhisperEngine(
  modelUrl: string,
  wasmUrl: string,
  createWorker: () => WorkerLike = defaultCreateWorker,
  language?: string,
  model?: WhisperModelSpec,
  clock: LoadClock = pageClock,
): WhisperEngine {
  let worker: WorkerLike | null = null;
  let loaded = false;
  let watched: WatchedLoad | null = null;
  let loadPromise: Promise<void> | null = null;
  let loading = false;
  let starting = false;
  let pct = 0;
  let nextId = 1;
  const pending = new Map<number, { resolve: (t: string) => void; reject: (e: WhisperEngineError) => void }>();
  const listeners = new Set<(pct: number) => void>();

  function stop(reason: string): void {
    worker?.terminate();
    worker = null;
    loaded = false;
    for (const p of pending.values()) p.reject(engineError("infer", reason));
    pending.clear();
  }

  function loadMessage(): WorkerRequest {
    const msg: WorkerRequest = { type: "load", modelUrl, wasmUrl };
    if (language !== undefined) msg.language = language;
    if (model) msg.model = model;
    return msg;
  }

  function tryLoad(msg: WorkerRequest, alive: () => void): LoadTry {
    stop("the speech model starts again");
    starting = false;
    const w = createWorker();
    worker = w;
    let settle!: { resolve: () => void; reject: (e: Error) => void };
    const done = new Promise<void>((resolve, reject) => {
      settle = { resolve, reject };
    });
    w.onmessage = (ev) => {
      if (worker !== w) return; // a late message of an ended worker
      const m = ev.data;
      switch (m.type) {
        case "progress":
          alive();
          pct = m.pct;
          for (const l of listeners) l(pct);
          return;
        case "alive":
          alive();
          return;
        case "step":
          alive();
          if (!starting) {
            starting = true;
            for (const l of listeners) l(pct);
          }
          return;
        case "ready":
          loaded = true;
          pct = 100;
          settle.resolve();
          return;
        case "result": {
          const p = pending.get(m.id);
          pending.delete(m.id);
          p?.resolve(m.text);
          return;
        }
        case "error": {
          const err = engineError(m.kind, m.message, m.stall);
          if (m.id !== undefined) {
            const p = pending.get(m.id);
            pending.delete(m.id);
            p?.reject(err);
          }
          if (m.kind === "load") {
            settle.reject(err);
          }
          return;
        }
      }
    };
    w.onerror = (ev) => {
      // The error is handled here. Without this the browser also reports it as an uncaught error.
      ev.preventDefault();
      if (worker !== w) return;
      const err = engineError("load", ev.message || "worker failed");
      if (loaded) stop(err.message);
      else settle.reject(err);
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

  const engine: WhisperEngine = {
    ensureLoaded() {
      if (loaded && worker) return Promise.resolve();
      if (loadPromise) return loadPromise;
      loading = true;
      starting = false;
      pct = 0;
      const l = watchLoad((alive) => tryLoad(loadMessage(), alive), clock);
      watched = l;
      const end = (): void => {
        if (watched === l) {
          watched = null;
          loadPromise = null;
          loading = false;
          starting = false;
        }
      };
      // Normalize any watchdog stallError to WhisperEngineError with kind: "load"
      const normalized = l.promise.then(
        () => { end(); },
        (e: unknown) => {
          end();
          if (e instanceof Error && (e as { kind?: string }).kind === "load") throw e;
          const stall = Boolean(e && typeof e === "object" && (e as { stall?: unknown }).stall);
          throw engineError("load", e instanceof Error ? e.message : String(e), stall);
        },
      );
      loadPromise = normalized;
      return normalized;
    },
    isLoading: () => loading,
    isStarting: () => loading && starting,
    percent: () => pct,
    onProgress(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    async transcribe(audio) {
      await engine.ensureLoaded();
      const w = worker;
      if (!w) throw engineError("infer", "disposed");
      const id = nextId++;
      const copy = audio.slice(); // the caller's array survives for Retry
      return new Promise<string>((resolve, reject) => {
        pending.set(id, { resolve, reject });
        w.postMessage({ type: "transcribe", id, audio: copy }, [copy.buffer]);
      });
    },
    dispose() {
      const l = watched;
      watched = null;
      loadPromise = null;
      loading = false;
      starting = false;
      listeners.clear();
      l?.cancel("disposed");
      stop("disposed");
    },
  };
  return engine;
}
