import type { WhisperModelSpec } from "./models-manifest.types.js";
import type { WhisperEngine, WhisperEngineError, WorkerLike, WorkerRequest, WorkerResponse } from "./types.js";

function engineError(kind: "load" | "infer", message: string): WhisperEngineError {
  return Object.assign(new Error(message), { kind });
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
): WhisperEngine {
  let worker: WorkerLike | null = null;
  let loadPromise: Promise<void> | null = null;
  let loadSettle: { resolve: () => void; reject: (e: WhisperEngineError) => void } | null = null;
  let loading = false;
  let pct = 0;
  let nextId = 1;
  const pending = new Map<number, { resolve: (t: string) => void; reject: (e: WhisperEngineError) => void }>();
  const listeners = new Set<(pct: number) => void>();

  function onMessage(msg: WorkerResponse): void {
    switch (msg.type) {
      case "progress":
        pct = msg.pct;
        for (const l of listeners) l(pct);
        return;
      case "ready":
        loading = false;
        pct = 100;
        loadSettle?.resolve();
        loadSettle = null;
        return;
      case "result": {
        const p = pending.get(msg.id);
        pending.delete(msg.id);
        p?.resolve(msg.text);
        return;
      }
      case "error": {
        const err = engineError(msg.kind, msg.message);
        if (msg.id !== undefined) {
          const p = pending.get(msg.id);
          pending.delete(msg.id);
          p?.reject(err);
        }
        if (msg.kind === "load") {
          loading = false;
          loadPromise = null; // next ensureLoaded() posts "load" again (Retry)
          loadSettle?.reject(err);
          loadSettle = null;
        }
        return;
      }
    }
  }

  function ensureWorker(): WorkerLike {
    if (worker) return worker;
    const w = createWorker();
    w.onmessage = (ev) => onMessage(ev.data);
    w.onerror = (ev) => {
      // The error is handled here. Without this the browser also reports it as an uncaught error.
      ev.preventDefault();
      onMessage({ type: "error", kind: "load", message: ev.message || "worker failed" });
    };
    worker = w;
    return w;
  }

  return {
    ensureLoaded() {
      if (loadPromise) return loadPromise;
      loading = true;
      pct = 0;
      loadPromise = new Promise<void>((resolve, reject) => {
        loadSettle = { resolve, reject };
      });
      const msg: WorkerRequest = { type: "load", modelUrl, wasmUrl };
      if (language !== undefined) msg.language = language;
      if (model) msg.model = model;
      ensureWorker().postMessage(msg);
      return loadPromise;
    },
    isLoading: () => loading,
    percent: () => pct,
    onProgress(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    async transcribe(audio) {
      await this.ensureLoaded();
      const id = nextId++;
      const copy = audio.slice(); // the caller's array survives for Retry
      return new Promise<string>((resolve, reject) => {
        pending.set(id, { resolve, reject });
        ensureWorker().postMessage({ type: "transcribe", id, audio: copy }, [copy.buffer]);
      });
    },
    dispose() {
      worker?.terminate();
      worker = null;
      loadPromise = null;
      loading = false;
      listeners.clear();
      for (const p of pending.values()) p.reject(engineError("infer", "disposed"));
      pending.clear();
    },
  };
}
