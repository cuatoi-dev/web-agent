import { afterEach, describe, expect, it, vi } from "vitest";
import { createWorkerHandler } from "./worker-core.js";
import type { ModelsManifest, TransformersLib, WorkerResponse } from "./types.js";

const DEFAULT_MANIFEST: ModelsManifest = {
  version: 1,
  whisper: { dir: "whisper-base.en", dtype: "q8", multilingual: false },
  vad: { file: "silero-vad/silero_vad_v5.onnx" },
};

interface SetupOpts {
  reject?: Error;
  asr?: ReturnType<typeof vi.fn>;
  manifest?: ModelsManifest;
  fetch?: ReturnType<typeof vi.fn>;
}

function setup(opts: SetupOpts = {}) {
  const env = {
    allowRemoteModels: true,
    allowLocalModels: false,
    localModelPath: "/models/",
    backends: { onnx: { wasm: {} as { wasmPaths?: unknown } } },
  };
  const asr = opts.asr ?? vi.fn(() => Promise.resolve({ text: "hello" }));
  // a tiny vocabulary: token 0 is "$", token 2 is " €"; encode gives [3] for " ¥"
  const vocab = ["$", "word", " €"];
  const tokenizer = {
    model: { vocab },
    decode: vi.fn((ids: number[]) => ids.map((i) => vocab[i] ?? "").join("")),
    encode: vi.fn((text: string) => (text === " ¥" ? [3] : [])),
  };
  (asr as unknown as { tokenizer: unknown }).tokenizer = tokenizer;
  let cb: ((p: { status: string; file?: string; loaded?: number; total?: number }) => void) | undefined;
  const pipeline = vi.fn((_t: string, _m: string, o: { progress_callback: typeof cb }) => {
    cb = o.progress_callback;
    return opts.reject ? Promise.reject(opts.reject) : Promise.resolve(asr);
  });
  const lib = { env, pipeline } as unknown as TransformersLib;
  const loadLib = vi.fn(() => Promise.resolve(lib));
  const fetchFn = opts.fetch ?? vi.fn(() => Promise.resolve({
    ok: true,
    json: () => Promise.resolve(opts.manifest ?? DEFAULT_MANIFEST),
  }));
  const posts: WorkerResponse[] = [];
  const handle = createWorkerHandler(loadLib, (m) => posts.push(m), fetchFn as unknown as typeof fetch);
  const flush = async (): Promise<void> => { for (let i = 0; i < 10; i++) await Promise.resolve(); };
  return {
    env, asr, pipeline, tokenizer, loadLib, posts, handle, flush, fetchFn,
    progress: (p: Parameters<NonNullable<typeof cb>>[0]) => cb?.(p),
  };
}

afterEach(() => { vi.restoreAllMocks(); });

const BAD_WORDS = [[0], [2], [3]];

describe("createWorkerHandler", () => {
  it("reads models.json with no cache, configures the environment and posts ready", async () => {
    const s = setup();
    await s.handle({ type: "load", modelUrl: "http://h.test/m/", wasmUrl: "http://h.test/o/" });
    await s.flush();
    expect(s.fetchFn).toHaveBeenCalledWith("http://h.test/m/models.json", { cache: "no-store" });
    expect(s.env.allowRemoteModels).toBe(false);
    expect(s.env.allowLocalModels).toBe(true);
    expect(s.env.localModelPath).toBe("http://h.test/m/");
    expect((s.env as { useWasmCache?: boolean }).useWasmCache).toBe(false);
    expect(s.env.backends.onnx.wasm.wasmPaths).toEqual({
      mjs: "http://h.test/o/ort-wasm-simd-threaded.mjs",
      wasm: "http://h.test/o/ort-wasm-simd-threaded.wasm",
    });
    expect(s.pipeline).toHaveBeenCalledWith("automatic-speech-recognition", "whisper-base.en", {
      device: "wasm",
      dtype: { encoder_model: "q8", decoder_model_merged: "q8" },
      progress_callback: expect.any(Function),
    });
    expect(s.posts).toContainEqual({ type: "ready" });
  });

  it("builds the currency block list once at load, not on each transcribe", async () => {
    const s = setup();
    await s.handle({ type: "load", modelUrl: "m/", wasmUrl: "w/" });
    await s.flush();
    const decodeCalls = s.tokenizer.decode.mock.calls.length;
    const encodeCalls = s.tokenizer.encode.mock.calls.length;
    expect(decodeCalls).toBeGreaterThan(0);
    await s.handle({ type: "transcribe", id: 1, audio: new Float32Array(1) });
    await s.handle({ type: "transcribe", id: 2, audio: new Float32Array(1) });
    expect(s.tokenizer.decode.mock.calls.length).toBe(decodeCalls);
    expect(s.tokenizer.encode.mock.calls.length).toBe(encodeCalls);
    const lists = s.asr.mock.calls.map((c) => (c[1] as { bad_words_ids: number[][] }).bad_words_ids);
    expect(lists[0]).toEqual(BAD_WORDS);
    expect(lists[1]).toBe(lists[0]);
  });

  it("uses the directory and dtype named in models.json", async () => {
    const s = setup({
      manifest: {
        version: 1,
        whisper: { dir: "owner--model-abcdef12", dtype: "q4", multilingual: true },
        vad: { file: "silero-vad/silero_vad_v5.onnx" },
      },
    });
    await s.handle({ type: "load", modelUrl: "m/", wasmUrl: "w/" });
    await s.flush();
    expect(s.pipeline).toHaveBeenCalledWith("automatic-speech-recognition", "owner--model-abcdef12", {
      device: "wasm",
      dtype: { encoder_model: "q4", decoder_model_merged: "q4" },
      progress_callback: expect.any(Function),
    });
  });

  it("posts a load error and logs once when models.json is missing", async () => {
    const error = vi.spyOn(console, "error").mockImplementation(() => undefined);
    const fetchFn = vi.fn(() => Promise.resolve({ ok: false, status: 404, json: () => Promise.resolve({}) }));
    const s = setup({ fetch: fetchFn });
    await s.handle({ type: "load", modelUrl: "m/", wasmUrl: "w/" });
    await s.flush();
    expect(s.posts).toContainEqual(expect.objectContaining({ type: "error", kind: "load" }));
    expect(error).toHaveBeenCalledTimes(1);
    expect(String(error.mock.calls[0][0])).toContain("copy-assets");
    await s.handle({ type: "load", modelUrl: "m/", wasmUrl: "w/" });
    await s.flush();
    expect(error).toHaveBeenCalledTimes(1);
  });

  it("posts a load error when models.json is invalid", async () => {
    const error = vi.spyOn(console, "error").mockImplementation(() => undefined);
    const fetchFn = vi.fn(() => Promise.resolve({
      ok: true,
      json: () => Promise.resolve({ version: 1, whisper: { dir: "../escape", dtype: "q8", multilingual: false }, vad: { file: "x" } }),
    }));
    const s = setup({ fetch: fetchFn });
    await s.handle({ type: "load", modelUrl: "m/", wasmUrl: "w/" });
    await s.flush();
    expect(s.posts).toContainEqual(expect.objectContaining({
      type: "error", kind: "load", message: expect.stringContaining("copy-assets"),
    }));
    expect(error).toHaveBeenCalledTimes(1);
    expect(s.pipeline).not.toHaveBeenCalled();
  });

  it("posts every progress report as a sign of life and never goes back", async () => {
    const s = setup();
    await s.handle({ type: "load", modelUrl: "m/", wasmUrl: "w/" });
    await s.flush();
    s.progress({ status: "progress", file: "a", loaded: 50, total: 100 });
    s.progress({ status: "progress", file: "b", loaded: 0, total: 100 });
    s.progress({ status: "initiate", file: "c" });
    s.progress({ status: "progress", file: "b", loaded: 0, total: 100 });
    expect(s.posts.filter((p) => p.type === "progress")).toEqual([
      { type: "progress", pct: 50 },
      { type: "progress", pct: 50 },
      { type: "progress", pct: 50 },
    ]);
  });

  it("loads only once for repeated load messages", async () => {
    const s = setup();
    await s.handle({ type: "load", modelUrl: "m/", wasmUrl: "w/" });
    await s.handle({ type: "load", modelUrl: "m/", wasmUrl: "w/" });
    await s.flush();
    expect(s.loadLib).toHaveBeenCalledTimes(1);
    expect(s.fetchFn).toHaveBeenCalledTimes(1);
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

  it("transcribes an English-only model with chunking and no language options", async () => {
    const s = setup();
    await s.handle({ type: "load", modelUrl: "m/", wasmUrl: "w/" });
    await s.flush();
    const audio = new Float32Array(8);
    await s.handle({ type: "transcribe", id: 7, audio });
    expect(s.asr).toHaveBeenCalledWith(audio, { chunk_length_s: 30, stride_length_s: 5, bad_words_ids: BAD_WORDS });
    expect(s.posts).toContainEqual({ type: "result", id: 7, text: "hello" });
    s.asr.mockResolvedValueOnce([{ text: "a" }, { text: "b" }]);
    await s.handle({ type: "transcribe", id: 8, audio });
    expect(s.posts).toContainEqual({ type: "result", id: 8, text: "a b" });
  });

  it("passes language and task to a multilingual model, defaulting to English", async () => {
    const multilingual: ModelsManifest = {
      version: 1,
      whisper: { dir: "multilingual-model", dtype: "q8", multilingual: true },
      vad: { file: "silero-vad/silero_vad_v5.onnx" },
    };
    const s = setup({ manifest: multilingual });
    await s.handle({ type: "load", modelUrl: "m/", wasmUrl: "w/" });
    await s.flush();
    const audio = new Float32Array(8);
    await s.handle({ type: "transcribe", id: 1, audio });
    expect(s.asr).toHaveBeenCalledWith(audio, {
      chunk_length_s: 30, stride_length_s: 5, bad_words_ids: BAD_WORDS, language: "en", task: "transcribe",
    });

    const t = setup({ manifest: multilingual });
    await t.handle({ type: "load", modelUrl: "m/", wasmUrl: "w/", language: "fr" });
    await t.flush();
    await t.handle({ type: "transcribe", id: 2, audio });
    expect(t.asr).toHaveBeenCalledWith(audio, {
      chunk_length_s: 30, stride_length_s: 5, bad_words_ids: BAD_WORDS, language: "fr", task: "transcribe",
    });
  });

  it("warns once and ignores a non-English language on an English-only model", async () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => undefined);
    const s = setup();
    await s.handle({ type: "load", modelUrl: "m/", wasmUrl: "w/", language: "fr" });
    await s.flush();
    expect(warn).toHaveBeenCalledTimes(1);
    expect(String(warn.mock.calls[0][0])).toContain("language");
    const audio = new Float32Array(8);
    await s.handle({ type: "transcribe", id: 1, audio });
    expect(s.asr).toHaveBeenCalledWith(audio, { chunk_length_s: 30, stride_length_s: 5, bad_words_ids: BAD_WORDS });
  });

  it("does not warn for English or unset language on an English-only model", async () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => undefined);
    const a = setup();
    await a.handle({ type: "load", modelUrl: "m/", wasmUrl: "w/", language: "en" });
    await a.flush();
    const b = setup();
    await b.handle({ type: "load", modelUrl: "m/", wasmUrl: "w/" });
    await b.flush();
    expect(warn).not.toHaveBeenCalled();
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
