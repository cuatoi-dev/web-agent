import { describe, expect, it, vi } from "vitest";
import { createWorkerHandler } from "./worker-core.js";
import type { TransformersLib, WorkerResponse } from "./types.js";

function setup(opts: { reject?: Error; asr?: ReturnType<typeof vi.fn> } = {}) {
  const env = {
    allowRemoteModels: true,
    allowLocalModels: false,
    localModelPath: "/models/",
    backends: { onnx: { wasm: {} as { wasmPaths?: unknown } } },
  };
  const asr = opts.asr ?? vi.fn(() => Promise.resolve({ text: "hello" }));
  let cb: ((p: { status: string; file?: string; loaded?: number; total?: number }) => void) | undefined;
  const pipeline = vi.fn((_t: string, _m: string, o: { progress_callback: typeof cb }) => {
    cb = o.progress_callback;
    return opts.reject ? Promise.reject(opts.reject) : Promise.resolve(asr);
  });
  const lib = { env, pipeline } as unknown as TransformersLib;
  const loadLib = vi.fn(() => Promise.resolve(lib));
  const posts: WorkerResponse[] = [];
  const handle = createWorkerHandler(loadLib, (m) => posts.push(m));
  const flush = async (): Promise<void> => { for (let i = 0; i < 6; i++) await Promise.resolve(); };
  return { env, asr, pipeline, loadLib, posts, handle, flush, progress: (p: Parameters<NonNullable<typeof cb>>[0]) => cb?.(p) };
}

describe("createWorkerHandler", () => {
  it("configures the environment, loads the pipeline and posts ready", async () => {
    const s = setup();
    await s.handle({ type: "load", modelUrl: "http://h.test/m/", wasmUrl: "http://h.test/o/" });
    await s.flush();
    expect(s.env.allowRemoteModels).toBe(false);
    expect(s.env.allowLocalModels).toBe(true);
    expect(s.env.localModelPath).toBe("http://h.test/m/");
    expect((s.env as { useWasmCache?: boolean }).useWasmCache).toBe(false);
    expect(s.env.backends.onnx.wasm.wasmPaths).toEqual({
      mjs: "http://h.test/o/ort-wasm-simd-threaded.mjs",
      wasm: "http://h.test/o/ort-wasm-simd-threaded.wasm",
    });
    expect(s.pipeline).toHaveBeenCalledWith("automatic-speech-recognition", "whisper-tiny.en", {
      device: "wasm",
      dtype: { encoder_model: "q8", decoder_model_merged: "q8" },
      progress_callback: expect.any(Function),
    });
    expect(s.posts).toContainEqual({ type: "ready" });
  });

  it("posts progress only on a changed percent from progress events", async () => {
    const s = setup();
    await s.handle({ type: "load", modelUrl: "m/", wasmUrl: "w/" });
    await s.flush();
    s.progress({ status: "progress", file: "a", loaded: 50, total: 100 });
    s.progress({ status: "progress", file: "b", loaded: 0, total: 100 });
    s.progress({ status: "initiate", file: "c" });
    s.progress({ status: "progress", file: "b", loaded: 0, total: 100 });
    expect(s.posts.filter((p) => p.type === "progress")).toEqual([
      { type: "progress", pct: 50 },
      { type: "progress", pct: 25 },
    ]);
  });

  it("loads only once for repeated load messages", async () => {
    const s = setup();
    await s.handle({ type: "load", modelUrl: "m/", wasmUrl: "w/" });
    await s.handle({ type: "load", modelUrl: "m/", wasmUrl: "w/" });
    await s.flush();
    expect(s.loadLib).toHaveBeenCalledTimes(1);
    expect(s.pipeline).toHaveBeenCalledTimes(1);
    expect(s.posts.filter((p) => p.type === "ready").length).toBe(2);
  });

  it("posts a load error and allows a retry", async () => {
    const s = setup({ reject: new Error("Could not locate file") });
    await s.handle({ type: "load", modelUrl: "m/", wasmUrl: "w/" });
    await s.flush();
    expect(s.posts).toContainEqual({ type: "error", kind: "load", message: "Could not locate file" });
    await s.handle({ type: "load", modelUrl: "m/", wasmUrl: "w/" });
    await s.flush();
    expect(s.pipeline).toHaveBeenCalledTimes(2);
  });

  it("transcribes with chunking and joins array output", async () => {
    const s = setup();
    await s.handle({ type: "load", modelUrl: "m/", wasmUrl: "w/" });
    await s.flush();
    const audio = new Float32Array(8);
    await s.handle({ type: "transcribe", id: 7, audio });
    expect(s.asr).toHaveBeenCalledWith(audio, { chunk_length_s: 30, stride_length_s: 5 });
    expect(s.posts).toContainEqual({ type: "result", id: 7, text: "hello" });
    s.asr.mockResolvedValueOnce([{ text: "a" }, { text: "b" }]);
    await s.handle({ type: "transcribe", id: 8, audio });
    expect(s.posts).toContainEqual({ type: "result", id: 8, text: "a b" });
  });

  it("posts an infer error when the model throws", async () => {
    const s = setup({ asr: vi.fn(() => Promise.reject(new Error("oom"))) });
    await s.handle({ type: "load", modelUrl: "m/", wasmUrl: "w/" });
    await s.flush();
    await s.handle({ type: "transcribe", id: 3, audio: new Float32Array(1) });
    expect(s.posts).toContainEqual({ type: "error", kind: "infer", id: 3, message: "oom" });
  });

  it("posts a load error for a transcribe before any load", async () => {
    const s = setup();
    await s.handle({ type: "transcribe", id: 1, audio: new Float32Array(1) });
    expect(s.posts).toContainEqual(expect.objectContaining({ type: "error", kind: "load", id: 1 }));
  });
});
