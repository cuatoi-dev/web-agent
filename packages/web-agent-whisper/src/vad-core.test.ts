import { describe, expect, it, vi } from "vitest";
import { createVadHandler } from "./vad-core.js";
import type { VadOrtLib, VadWorkerResponse } from "./types.js";

const MANIFEST = {
  version: 1,
  whisper: { dir: "whisper-base.en", dtype: "q8", multilingual: false },
  vad: { file: "silero-vad/silero_vad_v5.onnx" },
};

interface FakeTensor { type: string; data: Float32Array | BigInt64Array; dims: readonly number[] }

function setup(opts: { fetchOk?: boolean; create?: () => Promise<unknown>; gate?: Promise<void> } = {}) {
  const runs: { input: FakeTensor; state: unknown; sr: FakeTensor }[] = [];
  let n = 0;
  const session = {
    run: vi.fn((feeds: Record<string, unknown>) => {
      runs.push({ input: feeds.input as FakeTensor, state: feeds.state, sr: feeds.sr as FakeTensor });
      n += 1;
      return Promise.resolve({ output: { data: new Float32Array([n / 100]) }, stateN: { stateFor: n } });
    }),
    release: vi.fn(() => Promise.resolve()),
  };
  const env = { wasm: {} as { numThreads?: number; wasmPaths?: unknown } };
  const create = vi.fn(() => {
    if (opts.create) return opts.create();
    return (opts.gate ?? Promise.resolve()).then(() => session);
  });
  class Tensor {
    constructor(public type: string, public data: Float32Array | BigInt64Array, public dims: readonly number[]) {}
  }
  const ort = { env, Tensor, InferenceSession: { create } } as unknown as VadOrtLib;
  const fetchFn = vi.fn(() => Promise.resolve({
    ok: opts.fetchOk ?? true,
    json: () => Promise.resolve(MANIFEST),
  }));
  const posts: VadWorkerResponse[] = [];
  const handle = createVadHandler(() => Promise.resolve(ort), (m) => posts.push(m), fetchFn as unknown as typeof fetch);
  return { runs, session, env, create, fetchFn, posts, handle };
}

const load = { type: "load", modelUrl: "http://h/m/", wasmUrl: "http://h/o/" } as const;
const ramp = (from: number, n: number): Float32Array => Float32Array.from({ length: n }, (_, i) => from + i);
const frames = (posts: VadWorkerResponse[]) => posts.filter((p): p is Extract<VadWorkerResponse, { type: "frame" }> => p.type === "frame");

describe("createVadHandler", () => {
  it("reads models.json without cache and creates a one-thread session on the named file", async () => {
    const s = setup();
    await s.handle(load);
    expect(s.fetchFn).toHaveBeenCalledWith("http://h/m/models.json", { cache: "no-store" });
    expect(s.env.wasm.numThreads).toBe(1);
    expect(s.env.wasm.wasmPaths).toEqual({
      mjs: "http://h/o/ort-wasm-simd-threaded.mjs",
      wasm: "http://h/o/ort-wasm-simd-threaded.wasm",
    });
    expect(s.create).toHaveBeenCalledWith("http://h/m/silero-vad/silero_vad_v5.onnx", {
      executionProviders: ["wasm"], graphOptimizationLevel: "all",
    });
  });

  it("runs one silent warm-up frame before ready and posts no frame for it", async () => {
    const s = setup();
    await s.handle(load);
    expect(s.runs).toHaveLength(1);
    const w = s.runs[0];
    expect(w.input.type).toBe("float32");
    expect(w.input.dims).toEqual([1, 576]);
    expect(Array.from(w.input.data as Float32Array).every((x) => x === 0)).toBe(true);
    expect((w.state as FakeTensor).dims).toEqual([2, 1, 128]);
    expect(w.sr.type).toBe("int64");
    expect(w.sr.dims).toEqual([]);
    expect(Array.from(w.sr.data as BigInt64Array)).toEqual([16000n]);
    expect(s.posts).toEqual([{ type: "step", step: "start" }, { type: "ready" }]);
  });

  it("feeds each frame as the last 64 samples before plus 512 new ones, and carries the state", async () => {
    const s = setup();
    await s.handle(load);
    await s.handle({ type: "audio", samples: ramp(1, 1024), sampleRate: 16000 });
    const f = frames(s.posts);
    expect(f).toHaveLength(2);
    expect(Array.from(f[0].samples)).toEqual(Array.from(ramp(1, 512)));
    expect(Array.from(f[1].samples)).toEqual(Array.from(ramp(513, 512)));
    const first = s.runs[1].input.data as Float32Array;
    const second = s.runs[2].input.data as Float32Array;
    expect(Array.from(first.slice(0, 64)).every((x) => x === 0)).toBe(true);
    expect(Array.from(second.slice(0, 64))).toEqual(Array.from(f[0].samples.slice(448)));
    expect(Array.from(second.slice(64))).toEqual(Array.from(f[1].samples));
    expect(s.runs[1].state).toEqual({ stateFor: 1 }); // warm-up's stateN
    expect(s.runs[2].state).toEqual({ stateFor: 2 });
    expect(f[0].score).toBeCloseTo(0.02);
    expect(f[1].score).toBeCloseTo(0.03);
  });

  it("gives the same frames for small chunks as for one chunk", async () => {
    const a = setup();
    await a.handle(load);
    await a.handle({ type: "audio", samples: ramp(1, 1024), sampleRate: 16000 });
    const b = setup();
    await b.handle(load);
    await b.handle({ type: "audio", samples: ramp(1, 300), sampleRate: 16000 });
    expect(frames(b.posts)).toHaveLength(0);
    await b.handle({ type: "audio", samples: ramp(301, 724), sampleRate: 16000 });
    expect(frames(b.posts).map((f) => Array.from(f.samples))).toEqual(frames(a.posts).map((f) => Array.from(f.samples)));
  });

  it("keeps audio sent while the model loads and posts its frames in order after ready", async () => {
    let open!: () => void;
    const gate = new Promise<void>((r) => { open = r; });
    const s = setup({ gate });
    const loading = s.handle(load);
    await s.handle({ type: "audio", samples: ramp(1, 600), sampleRate: 16000 });
    await s.handle({ type: "audio", samples: ramp(601, 424), sampleRate: 16000 });
    expect(frames(s.posts)).toHaveLength(0);
    open();
    await loading;
    const f = frames(s.posts);
    expect(f).toHaveLength(2);
    expect(Array.from(f[0].samples)).toEqual(Array.from(ramp(1, 512)));
    expect(Array.from(f[1].samples)).toEqual(Array.from(ramp(513, 512)));
    expect(s.posts[0]).toEqual({ type: "step", step: "start" });
    expect(s.posts[1]).toEqual({ type: "ready" });
  });

  it("resamples 48 kHz input to the average of every 3 samples", async () => {
    const s = setup();
    await s.handle(load);
    const input = ramp(0, 1536 + 1); // one extra sample closes the last bucket
    await s.handle({ type: "audio", samples: input, sampleRate: 48000 });
    const f = frames(s.posts);
    expect(f).toHaveLength(1);
    const want = Array.from({ length: 512 }, (_, i) => (3 * i + 3 * i + 1 + 3 * i + 2) / 3);
    expect(Array.from(f[0].samples)).toEqual(want);
  });

  it("gives the same output for 48 kHz audio in one chunk or two", async () => {
    const whole = setup();
    await whole.handle(load);
    await whole.handle({ type: "audio", samples: ramp(0, 1537), sampleRate: 48000 });
    const split = setup();
    await split.handle(load);
    await split.handle({ type: "audio", samples: ramp(0, 1000), sampleRate: 48000 });
    await split.handle({ type: "audio", samples: ramp(1000, 537), sampleRate: 48000 });
    expect(frames(split.posts).map((f) => Array.from(f.samples))).toEqual(frames(whole.posts).map((f) => Array.from(f.samples)));
  });

  it("averages the samples that fall in each output sample at 44.1 kHz", async () => {
    const s = setup();
    await s.handle(load);
    const input = new Float32Array(Math.ceil(513 * (44100 / 16000)) + 2).fill(1);
    await s.handle({ type: "audio", samples: input, sampleRate: 44100 });
    const f = frames(s.posts);
    expect(f).toHaveLength(1);
    expect(Array.from(f[0].samples).every((x) => x === 1)).toBe(true);
  });

  it("passes 16 kHz samples through unchanged", async () => {
    const s = setup();
    await s.handle(load);
    const input = Float32Array.from({ length: 512 }, (_, i) => Math.sin(i));
    await s.handle({ type: "audio", samples: input, sampleRate: 16000 });
    expect(Array.from(frames(s.posts)[0].samples)).toEqual(Array.from(input));
  });

  it("posts an error that names copy-assets for a missing models.json, and retries on the next load", async () => {
    const s = setup({ fetchOk: false });
    await s.handle(load);
    expect(s.posts).toEqual([{ type: "error", message: expect.stringContaining("copy-assets") }]);
    await s.handle(load);
    expect(s.fetchFn).toHaveBeenCalledTimes(2);
  });

  it("posts an error and no ready when the session cannot be created", async () => {
    const s = setup({ create: () => Promise.reject(new Error("bad onnx")) });
    await s.handle(load);
    expect(s.posts).toEqual([{ type: "step", step: "start" }, { type: "error", message: "bad onnx" }]);
  });

  it("loads only once for repeated load messages", async () => {
    const s = setup();
    await s.handle(load);
    await s.handle(load);
    expect(s.create).toHaveBeenCalledTimes(1);
  });
});
