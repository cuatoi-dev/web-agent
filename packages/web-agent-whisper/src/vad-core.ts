import type { VadHandlerHooks } from "./load-watchdog.types.js";
export type { VadHandlerHooks };
import { parseModelsManifest } from "./models-manifest.js";
import type { VadOrtLib, VadSession, VadWorkerRequest, VadWorkerResponse } from "./types.js";

const FRAME = 512;
const CONTEXT = 64;
const RATE = 16000;
const MANIFEST_MESSAGE = "models.json is missing or invalid; run web-agent-whisper copy-assets";

const DEFAULT_VAD_HOOKS: VadHandlerHooks = {
  stalled: () => false,
  setVisible: () => undefined,
};

/** Builds the speech detection worker's handler. `loadOrt` and `fetchFn` are the seams. */
export function createVadHandler(
  loadOrt: () => Promise<VadOrtLib>,
  post: (msg: VadWorkerResponse) => void,
  fetchFn: typeof fetch = globalThis.fetch,
  hooks: VadHandlerHooks = DEFAULT_VAD_HOOKS,
): (msg: VadWorkerRequest) => Promise<void> {
  let ort: VadOrtLib | null = null;
  let session: VadSession | null = null;
  let state: unknown = null;
  let sr: unknown = null;
  let loading = false;
  let ready = false;
  let context = new Float32Array(CONTEXT);
  let carry = new Float32Array(0);
  const pending: Float32Array[] = [];
  // resampler state, kept across messages
  let inputIndex = 0;
  let curBucket = -1;
  let sum = 0;
  let count = 0;
  let lastAvg = 0;
  let running: Promise<void> = Promise.resolve();

  function resample(samples: Float32Array, sampleRate: number): Float32Array {
    if (sampleRate === RATE) return samples.slice();
    const out: number[] = [];
    for (const x of samples) {
      const b = Math.floor((inputIndex * RATE) / sampleRate);
      inputIndex += 1;
      if (b !== curBucket) {
        if (curBucket >= 0) {
          lastAvg = sum / count;
          out.push(lastAvg);
          for (let k = curBucket + 1; k < b; k += 1) out.push(lastAvg); // only when sampleRate < 16000
        }
        curBucket = b;
        sum = 0;
        count = 0;
      }
      sum += x;
      count += 1;
    }
    return Float32Array.from(out);
  }

  async function readModelFile(modelUrl: string): Promise<string> {
    let res: Response;
    try {
      res = await fetchFn(`${modelUrl}models.json`, { cache: "no-store" });
    } catch {
      throw new Error(MANIFEST_MESSAGE);
    }
    if (!res.ok) throw new Error(MANIFEST_MESSAGE);
    let raw: unknown;
    try {
      raw = await res.json();
    } catch {
      throw new Error(MANIFEST_MESSAGE);
    }
    const meta = parseModelsManifest(raw);
    if (!meta) throw new Error(MANIFEST_MESSAGE);
    return modelUrl + meta.vad.file;
  }

  async function infer(frame: Float32Array): Promise<number> {
    if (!ort || !session) throw new Error("speech model not loaded");
    const input = new Float32Array(CONTEXT + FRAME);
    input.set(context, 0);
    input.set(frame, CONTEXT);
    const out = await session.run({
      input: new ort.Tensor("float32", input, [1, CONTEXT + FRAME]),
      state,
      sr,
    });
    context = frame.slice(FRAME - CONTEXT);
    state = out.stateN;
    return out.output.data[0];
  }

  async function drain(): Promise<void> {
    while (carry.length >= FRAME) {
      const frame = carry.slice(0, FRAME);
      carry = carry.slice(FRAME);
      const score = await infer(frame);
      post({ type: "frame", samples: frame, score });
    }
  }

  function enqueue(samples: Float32Array): void {
    const next = new Float32Array(carry.length + samples.length);
    next.set(carry, 0);
    next.set(samples, carry.length);
    carry = next;
  }

  async function load(modelUrl: string, wasmUrl: string): Promise<void> {
    const file = await readModelFile(modelUrl);
    const lib = await loadOrt();
    lib.env.wasm.numThreads = 1;
    lib.env.wasm.wasmPaths = {
      mjs: wasmUrl + "ort-wasm-simd-threaded.mjs",
      wasm: wasmUrl + "ort-wasm-simd-threaded.wasm",
    };
    post({ type: "step", step: "start" });
    const created = await lib.InferenceSession.create(file, {
      executionProviders: ["wasm"],
      graphOptimizationLevel: "all",
    });
    ort = lib;
    session = created;
    sr = new lib.Tensor("int64", new BigInt64Array([BigInt(RATE)]), []);
    state = new lib.Tensor("float32", new Float32Array(2 * 128), [2, 1, 128]);
    // warm-up: one silent frame. Its score is discarded and no frame is posted.
    await infer(new Float32Array(FRAME));
    context = new Float32Array(CONTEXT);
    ready = true;
    post({ type: "ready" });
    running = running.then(async () => {
      for (const p of pending.splice(0)) enqueue(p);
      try {
        await drain();
      } catch (e) {
        post({ type: "error", message: String(e instanceof Error ? e.message : e) });
      }
    });
    await running;
  }

  return async (msg) => {
    if (msg.type === "visible") {
      hooks.setVisible(msg.visible);
      return;
    }
    if (msg.type === "load") {
      if (ready || loading) return;
      loading = true;
      try {
        await load(msg.modelUrl, msg.wasmUrl);
      } catch (e) {
        loading = false; // a later "load" retries
        session = null;
        post({
          type: "error",
          message: String(e instanceof Error ? e.message : e),
          ...(hooks.stalled() ? { stall: true } : {}),
        });
      }
      return;
    }
    // msg.type === "audio": resample on arrival, in order
    const samples = resample(msg.samples, msg.sampleRate);
    if (!ready) {
      pending.push(samples);
      return;
    }
    running = running.then(async () => {
      enqueue(samples);
      try {
        await drain();
      } catch (e) {
        post({ type: "error", message: String(e instanceof Error ? e.message : e) });
      }
    });
    await running;
  };
}
