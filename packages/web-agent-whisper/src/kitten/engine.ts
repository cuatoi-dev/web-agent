import { pageClock, stallError, watchLoad } from "../load-watchdog.js";
import type { LoadClock, LoadTry, WatchedLoad } from "../load-watchdog.js";
import type { VoiceContext, VoiceEngine, VoiceModel } from "../runtime.types.js";
import type { KittenRequest, KittenWorkerLike } from "./kitten.types.js";

/** The voice of Kitten TTS 2 nano when the host names none: female. */
export const DEFAULT_SPEAKER = "serena";

/** The Kitten worker. `new URL("./worker.js", import.meta.url)` is the webpack 5 worker pattern. */
export function defaultCreateKittenWorker(): KittenWorkerLike {
  return new Worker(new URL("./worker.js", import.meta.url), { type: "module" });
}

/** The load message, or the reason it cannot start. */
function loadMessage(model: VoiceModel, ctx: VoiceContext): Extract<KittenRequest, { type: "load" }> {
  if (!model.files.model) throw new Error(`models.json: the voice model "${model.id}" has no file "model"`);
  if (!model.files.voices) throw new Error(`models.json: the voice model "${model.id}" has no file "voices"`);
  const files: Record<string, { path: string; sha256: string }> = {};
  for (const [role, f] of Object.entries(model.files)) files[role] = { path: f.path, sha256: f.sha256 };
  return {
    type: "load",
    modelUrl: ctx.modelUrl,
    wasmUrl: ctx.wasmUrl,
    dir: model.dir,
    files,
    speaker: ctx.speaker ?? DEFAULT_SPEAKER,
  };
}

/** One Kitten voice model in its own worker. */
export function createKittenEngine(
  model: VoiceModel,
  ctx: VoiceContext,
  createWorker: () => KittenWorkerLike = defaultCreateKittenWorker,
  clock: LoadClock = pageClock,
): VoiceEngine {
  let worker: KittenWorkerLike | null = null;
  let loaded = false;
  let loading: WatchedLoad | null = null;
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

  function tryLoad(msg: Extract<KittenRequest, { type: "load" }>, alive: () => void): LoadTry {
    stop("the voice model starts again");
    const w = createWorker();
    worker = w;
    let settle!: { resolve: () => void; reject: (e: Error) => void };
    const done = new Promise<void>((resolve, reject) => {
      settle = { resolve, reject };
    });
    w.onmessage = (ev) => {
      if (worker !== w) return;
      const m = ev.data;
      if (m.type === "progress") {
        alive();
        const pct = m.total > 0 ? Math.min(100, Math.floor((m.loaded / m.total) * 100)) : 0;
        for (const l of percentListeners) l(pct);
      } else if (m.type === "alive" || m.type === "step") {
        alive();
      } else if (m.type === "ready") {
        loaded = true;
        for (const l of percentListeners) l(100);
        settle.resolve();
      } else if (m.type === "audio") {
        const p = pending.get(m.id);
        pending.delete(m.id);
        p?.resolve({ samples: m.samples, sampleRate: m.sampleRate });
      } else if (m.id !== undefined) {
        const p = pending.get(m.id);
        pending.delete(m.id);
        p?.reject(new Error(m.message));
      } else if (loaded) {
        stop(m.message);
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
        if (worker === w) stop("the voice model starts again");
      },
      visibility(visible) {
        if (worker === w) w.postMessage({ type: "visible", visible });
      },
    };
  }

  const engine: VoiceEngine = {
    load(onPercent) {
      if (loaded && worker) return Promise.resolve();
      percentListeners.add(onPercent);
      if (loading) return loading.promise;
      let msg: ReturnType<typeof loadMessage>;
      try {
        msg = loadMessage(model, ctx);
      } catch (e) {
        percentListeners.clear();
        return Promise.reject(e instanceof Error ? e : new Error(String(e)));
      }
      const l = watchLoad((alive) => tryLoad(msg, alive), clock);
      loading = l;
      const end = (): void => {
        if (loading === l) loading = null;
        percentListeners.clear();
      };
      l.promise.then(end, end);
      return l.promise;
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
      l?.cancel("disposed");
      stop("disposed");
    },
  };
  return engine;
}
