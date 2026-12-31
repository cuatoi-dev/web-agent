import type {
  SpeechDetector, SpeechFrame, VadWorkerLike, VadWorkerResponse,
} from "./types.js";

/** The default worker. Same webpack 5 worker pattern as `engine.ts`. */
export function defaultCreateVadWorker(): VadWorkerLike {
  return new Worker(new URL("./vad-worker.js", import.meta.url), { type: "module" });
}

/** The page-side client of the speech detection worker. */
export function createSpeechDetector(
  modelUrl: string,
  wasmUrl: string,
  createWorker: () => VadWorkerLike = defaultCreateVadWorker,
): SpeechDetector {
  let worker: VadWorkerLike | null = null;
  let loadPromise: Promise<void> | null = null;
  let settle: { resolve: () => void; reject: (e: Error) => void } | null = null;
  const listeners = new Set<(frame: SpeechFrame) => void>();

  function onMessage(msg: VadWorkerResponse): void {
    if (msg.type === "frame") {
      for (const l of listeners) l({ samples: msg.samples, score: msg.score });
    } else if (msg.type === "ready") {
      settle?.resolve();
      settle = null;
    } else {
      if (settle) {
        loadPromise = null; // a failed load: the next ensureLoaded() posts "load" again
        settle.reject(new Error(msg.message));
        settle = null;
      }
    }
  }

  function ensureWorker(): VadWorkerLike {
    if (worker) return worker;
    const w = createWorker();
    w.onmessage = (ev) => onMessage(ev.data);
    w.onerror = (ev) => {
      // The error is handled here. Without this the browser also reports it as an uncaught error,
      // for example when dispose() stops a worker that is still loading its script.
      ev.preventDefault();
      onMessage({ type: "error", message: ev.message || "worker failed" });
    };
    worker = w;
    return w;
  }

  return {
    ensureLoaded() {
      if (loadPromise) return loadPromise;
      loadPromise = new Promise<void>((resolve, reject) => {
        settle = { resolve, reject };
      });
      ensureWorker().postMessage({ type: "load", modelUrl, wasmUrl });
      return loadPromise;
    },
    post(samples, sampleRate) {
      const copy = samples.slice();
      ensureWorker().postMessage({ type: "audio", samples: copy, sampleRate }, [copy.buffer]);
    },
    onFrame(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    dispose() {
      worker?.terminate();
      worker = null;
      loadPromise = null;
      settle = null;
      listeners.clear();
    },
  };
}
