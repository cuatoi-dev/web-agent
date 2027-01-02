import { pageClock, stallError, watchLoad } from "./load-watchdog.js";
import type { LoadClock, LoadTry, WatchedLoad } from "./load-watchdog.js";
import type {
  SpeechDetector, SpeechFrame, VadWorkerLike,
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
  clock: LoadClock = pageClock,
): SpeechDetector {
  let worker: VadWorkerLike | null = null;
  let loaded = false;
  let watched: WatchedLoad | null = null;
  let early: Array<{ samples: Float32Array; sampleRate: number }> = [];
  const listeners = new Set<(frame: SpeechFrame) => void>();

  function stop(): void {
    worker?.terminate();
    worker = null;
    loaded = false;
  }

  function postAudio(w: VadWorkerLike, samples: Float32Array, sampleRate: number): void {
    const copy = samples.slice();
    w.postMessage({ type: "audio", samples: copy, sampleRate }, [copy.buffer]);
  }

  function tryLoad(alive: () => void): LoadTry {
    stop();
    const w = createWorker();
    worker = w;
    let settle!: { resolve: () => void; reject: (e: Error) => void };
    const done = new Promise<void>((resolve, reject) => {
      settle = { resolve, reject };
    });
    w.onmessage = (ev) => {
      if (worker !== w) return; // a late message of an ended worker
      const msg = ev.data;
      if (msg.type === "frame") {
        for (const l of listeners) l({ samples: msg.samples, score: msg.score });
      } else if (msg.type === "alive" || msg.type === "step") {
        alive();
      } else if (msg.type === "ready") {
        loaded = true;
        early = [];
        settle.resolve();
      } else if (!loaded) {
        settle.reject(msg.stall ? stallError(msg.message) : new Error(msg.message));
      }
    };
    w.onerror = (ev) => {
      // The error is handled here. Without this the browser also reports it as an uncaught error,
      // for example when dispose() stops a worker that is still loading its script.
      ev.preventDefault();
      if (worker !== w) return;
      if (!loaded) settle.reject(new Error(ev.message || "worker failed"));
    };
    w.postMessage({ type: "load", modelUrl, wasmUrl });
    for (const e of early) postAudio(w, e.samples, e.sampleRate);
    return {
      done,
      end() {
        if (worker === w) stop();
      },
      visibility(visible) {
        if (worker === w) w.postMessage({ type: "visible", visible });
      },
    };
  }

  function ensureWorker(): VadWorkerLike {
    if (worker) return worker;
    const w = createWorker();
    worker = w;
    return w;
  }

  return {
    ensureLoaded() {
      if (loaded && worker) return Promise.resolve();
      if (watched) return watched.promise;
      const l = watchLoad((alive) => tryLoad(alive), clock);
      watched = l;
      const end = (): void => {
        if (watched === l) watched = null;
      };
      l.promise.then(end, end);
      return l.promise;
    },
    post(samples, sampleRate) {
      if (!loaded) {
        early.push({ samples: samples.slice(), sampleRate });
      }
      postAudio(ensureWorker(), samples, sampleRate);
    },
    onFrame(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    dispose() {
      const l = watched;
      watched = null;
      early = [];
      listeners.clear();
      l?.cancel("disposed");
      stop();
    },
  };
}
