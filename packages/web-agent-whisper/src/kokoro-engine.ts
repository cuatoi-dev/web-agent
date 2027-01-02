import { pageClock, stallError, watchLoad } from "./load-watchdog.js";
import type { LoadTry, WatchedLoad } from "./load-watchdog.js";
import type {
  KokoroEngine,
  KokoroEngineDeps,
  KokoroEngineState,
  KokoroJob,
  KokoroPiece,
  KokoroPieceError,
  KokoroWorkerLike,
  PendingPiece,
} from "./kokoro.types.js";

/** One piece may take this long. Past it the worker is ended, and the next say loads again. */
export const PIECE_LIMIT_MS = 120_000;

function pieceError(kind: "timeout" | "failed", message: string): KokoroPieceError {
  return Object.assign(new Error(message), { kind });
}

/**
 * The Kokoro engine for one pair of absolute folders: one worker at a time, the states, the
 * download percent, and the pieces in work. It never decides when to load; the voice calls ensureLoading.
 */
export function createKokoroEngine(modelUrl: string, wasmUrl: string, deps: KokoroEngineDeps): KokoroEngine {
  let state: KokoroEngineState = "idle";
  let percent = 0;
  let attempt = 0;
  let lastError: string | null = null;
  let voices: string[] = [];
  let worker: KokoroWorkerLike | null = null;
  let watched: WatchedLoad | null = null;
  let settle: ((s: "ready" | "failed") => void) | null = null;
  let settled: Promise<"ready" | "failed"> = Promise.resolve("failed");
  let nextId = 1;
  const pending = new Map<number, PendingPiece>();
  const listeners = new Set<() => void>();

  function notify(): void {
    for (const l of [...listeners]) l();
  }

  /** Ends the worker and rejects every piece in work. */
  function endWorker(kind: "timeout" | "failed", message: string, except?: number): void {
    worker?.terminate();
    worker = null;
    for (const [id, p] of [...pending]) {
      if (id === except) continue;
      deps.clearTimeout(p.timer);
      pending.delete(id);
      p.reject(pieceError(kind, message));
    }
  }

  // The voice layer logs the one console warning and calls onError("voice-load"); the reason is kept for it.
  function fail(reason: string): void {
    if (state !== "loading") return;
    endWorker("failed", reason);
    state = "failed";
    lastError = reason;
    settle?.("failed");
    settle = null;
    notify();
  }

  function toIdle(kind: "timeout" | "failed", message: string, except?: number): void {
    endWorker(kind, message, except);
    state = "idle";
    voices = [];
    notify();
  }

  function armPieceTimer(id: number): ReturnType<typeof setTimeout> {
    return deps.setTimeout(() => {
      const p = pending.get(id);
      if (!p) return;
      pending.delete(id);
      p.reject(pieceError("timeout", "the piece took longer than 120 s"));
      toIdle("failed", "the voice worker was ended after 120 s", id);
    }, PIECE_LIMIT_MS);
  }

  function tryLoad(alive: () => void): LoadTry {
    worker?.terminate();
    worker = null;
    const w = deps.createWorker();
    worker = w;
    let loadSettle!: { resolve: () => void; reject: (e: Error) => void };
    const done = new Promise<void>((resolve, reject) => {
      loadSettle = { resolve, reject };
    });
    w.onmessage = (ev) => {
      if (worker !== w) return;
      const msg = ev.data;
      if (msg.type === "progress") {
        if (state !== "loading") return;
        alive();
        if (msg.total > 0) percent = Math.max(percent, Math.min(99, Math.floor((msg.loaded / msg.total) * 100)));
        if (msg.loaded === msg.total) percent = 99;
        notify();
        return;
      }
      if (msg.type === "alive" || msg.type === "step") {
        if (state === "loading") alive();
        return;
      }
      if (msg.type === "ready") {
        if (state !== "loading") return;
        voices = msg.voices;
        loadSettle.resolve();
        return;
      }
      if (msg.type === "error" && msg.kind === "load") {
        loadSettle.reject(msg.stall ? stallError(msg.message) : new Error(msg.message));
        return;
      }
      if (msg.type === "working") {
        const p = pending.get(msg.id);
        if (!p) return;
        deps.clearTimeout(p.timer);
        p.timer = armPieceTimer(msg.id);
        return;
      }
      // audio, or a speak error: settle the piece, unless it was cancelled
      const id = msg.id ?? -1;
      const p = pending.get(id);
      if (!p) return;
      pending.delete(id);
      deps.clearTimeout(p.timer);
      if (msg.type === "audio") p.resolve({ samples: msg.samples, sampleRate: msg.sampleRate });
      else p.reject(pieceError("failed", msg.message));
    };
    w.onerror = (ev) => {
      ev.preventDefault?.();
      if (worker !== w) return;
      const message = ev.message || "the voice worker stopped";
      if (state === "loading") loadSettle.reject(new Error(message));
      else toIdle("failed", message);
    };
    w.postMessage({ type: "load", modelUrl, wasmUrl });
    return {
      done,
      end() {
        if (worker === w) {
          worker.terminate();
          worker = null;
        }
      },
      visibility(visible) {
        if (worker === w) w.postMessage({ type: "visible", visible });
      },
    };
  }

  function ensureLoading(): number {
    if (state === "loading" || state === "ready") return attempt;
    attempt += 1;
    state = "loading";
    percent = 0;
    lastError = null;
    settled = new Promise((resolve) => {
      settle = resolve;
    });
    const l = watchLoad((alive) => tryLoad(alive), deps.clock ?? pageClock);
    watched = l;
    l.promise.then(
      () => {
        if (watched !== l) return;
        watched = null;
        if (state !== "loading") return;
        state = "ready";
        percent = 100;
        settle?.("ready");
        settle = null;
        notify();
      },
      (e: unknown) => {
        if (watched !== l) return;
        watched = null;
        fail(e instanceof Error ? e.message : String(e));
      },
    );
    notify();
    return attempt;
  }

  function make(text: string, voice: string, speed: number): KokoroJob {
    const id = nextId++;
    const result = new Promise<KokoroPiece>((resolve, reject) => {
      if (state !== "ready" || !worker) {
        reject(pieceError("failed", "the natural voice is not loaded"));
        return;
      }
      const timer = armPieceTimer(id);
      pending.set(id, { resolve, reject, timer });
      worker.postMessage({ type: "speak", id, text, voice, speed });
    });
    return {
      result,
      cancel() {
        const p = pending.get(id);
        if (!p) return;
        pending.delete(id); // its late answer is ignored, and `result` never settles
        deps.clearTimeout(p.timer);
      },
    };
  }

  return {
    state: () => state,
    percent: () => percent,
    attempt: () => attempt,
    reason: () => lastError,
    voices: () => voices,
    ensureLoading,
    whenSettled: () => (state === "ready" ? Promise.resolve("ready") : state === "loading" ? settled : Promise.resolve("failed")),
    make,
    dispose() {
      const l = watched;
      watched = null;
      l?.cancel("disposed");
      endWorker("failed", "disposed");
      state = "idle";
      voices = [];
      settle?.("failed");
      settle = null;
      notify();
    },
    subscribe(listener) {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
  };
}

/** One engine per pair of folders, per `createWorker` source; the page-wide map is `pageKokoro`. */
export function createPageKokoro(deps: KokoroEngineDeps): (modelUrl: string, wasmUrl: string) => KokoroEngine {
  const engines = new Map<string, KokoroEngine>();
  return (modelUrl, wasmUrl) => {
    const key = `${modelUrl}\n${wasmUrl}`;
    let engine = engines.get(key);
    if (!engine) {
      engine = createKokoroEngine(modelUrl, wasmUrl, deps);
      engines.set(key, engine);
    }
    return engine;
  };
}

/** The real worker. `new URL(..., import.meta.url)` with a literal path, so webpack builds it. */
export function defaultCreateKokoroWorker(): KokoroWorkerLike {
  return new Worker(new URL("./kokoro-worker.js", import.meta.url), { type: "module" });
}

/** The page-wide engines. Reached only from agentVoice(), so a dictation-only bundle drops it and the worker. */
export const pageKokoro = createPageKokoro({
  createWorker: defaultCreateKokoroWorker,
  setTimeout: (fn, ms) => setTimeout(fn, ms),
  clearTimeout: (id) => clearTimeout(id),
});
