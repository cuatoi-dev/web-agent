import { describe, expect, it, vi } from "vitest";
import type { VoiceContext, VoiceModel } from "../runtime.types.js";
import { LOAD_STALL_MS } from "../load-watchdog.js";
import type { LoadClock } from "../load-watchdog.js";
import { createKittenEngine, DEFAULT_SPEAKER } from "./engine.js";
import { kittenWorkerFactory } from "./kitten-fakes.test-helpers.js";

const MODEL: VoiceModel = {
  id: "kitten-nano-en", runtime: "kitten", dir: "kitten-nano-en", languages: ["en"],
  files: {
    model: { path: "kitten_tts_2_nano_en.onnx", sha256: "a".repeat(64) },
    voices: { path: "voices_en.npz", sha256: "b".repeat(64) },
  },
};
const CTX: VoiceContext = {
  modelUrl: "https://s.test/web-agent-whisper/models/",
  wasmUrl: "https://s.test/web-agent-whisper/ort/",
};

describe("createKittenEngine", () => {
  it("sends the folders, files and speaker in one load message, and uses serena by default", async () => {
    const f = kittenWorkerFactory();
    const e = createKittenEngine(MODEL, CTX, f.createWorker);
    const pct: number[] = [];
    const p = e.load((p) => pct.push(p));
    expect(f.workers[0].posted[0]).toEqual({
      type: "load",
      modelUrl: CTX.modelUrl,
      wasmUrl: CTX.wasmUrl,
      dir: "kitten-nano-en",
      files: { model: MODEL.files.model, voices: MODEL.files.voices },
      speaker: DEFAULT_SPEAKER,
    });
    f.workers[0].emit({ type: "progress", loaded: 50, total: 100 });
    f.workers[0].emit({ type: "progress", loaded: 100, total: 100 });
    f.workers[0].emit({ type: "ready", speaker: DEFAULT_SPEAKER });
    await p;
    expect(pct).toEqual([50, 100, 100]);
    await e.load(() => undefined);
    expect(f.workers).toHaveLength(1);
  });

  it("a speaker from the voices option reaches the worker", () => {
    const f = kittenWorkerFactory();
    void createKittenEngine(MODEL, { ...CTX, speaker: "danny" }, f.createWorker).load(() => undefined);
    expect(f.workers[0].posted[0]).toMatchObject({ speaker: "danny" });
  });

  it("makes one sentence: posts speak, resolves with samples and rate", async () => {
    const f = kittenWorkerFactory();
    const e = createKittenEngine(MODEL, CTX, f.createWorker);
    const load = e.load(() => undefined);
    f.workers[0].emit({ type: "ready", speaker: "serena" });
    await load;
    const p = e.make("Hello.", { speed: 1.2, signal: new AbortController().signal });
    await Promise.resolve();
    expect(f.workers[0].speaks()).toEqual([{ type: "speak", id: 1, text: "Hello.", speed: 1.2 }]);
    f.workers[0].emit({ type: "audio", id: 1, samples: new Float32Array([0.5]), sampleRate: 24000 });
    await expect(p).resolves.toEqual({ samples: new Float32Array([0.5]), sampleRate: 24000 });
  });

  it("abort rejects the piece; dispose ends the worker and rejects a piece in work", async () => {
    const f = kittenWorkerFactory();
    const e = createKittenEngine(MODEL, CTX, f.createWorker);
    const load = e.load(() => undefined);
    f.workers[0].emit({ type: "ready", speaker: "serena" });
    await load;
    const c = new AbortController();
    const aborted = e.make("One.", { speed: 1, signal: c.signal });
    c.abort();
    await expect(aborted).rejects.toThrow("aborted");
    const pending = e.make("Two.", { speed: 1, signal: new AbortController().signal });
    e.dispose();
    expect(f.workers[0].terminated).toBe(true);
    await expect(pending).rejects.toThrow("disposed");
  });

  it("a load error rejects with the worker's message, and the next load starts a new worker", async () => {
    const f = kittenWorkerFactory();
    const e = createKittenEngine(MODEL, CTX, f.createWorker);
    const first = e.load(() => undefined);
    f.workers[0].emit({ type: "error", kind: "load", message: "voices_en.npz: HTTP 404" });
    await expect(first).rejects.toThrow("HTTP 404");
    const second = e.load(() => undefined);
    expect(f.workers).toHaveLength(2);
    f.workers[1].emit({ type: "ready", speaker: "serena" });
    await expect(second).resolves.toBeUndefined();
  });

  it("a crash of the worker rejects the load", async () => {
    const f = kittenWorkerFactory();
    const e = createKittenEngine(MODEL, CTX, f.createWorker);
    const p = e.load(() => undefined);
    f.workers[0].onerror?.({ message: "worker died", preventDefault: vi.fn() } as unknown as ErrorEvent);
    await expect(p).rejects.toThrow("worker died");
  });

  it("a models.json entry without its files rejects before any worker starts", async () => {
    const f = kittenWorkerFactory();
    const e = createKittenEngine({ ...MODEL, files: {} }, CTX, f.createWorker);
    await expect(e.load(() => undefined)).rejects.toThrow('the voice model "kitten-nano-en" has no file "model"');
    expect(f.workers).toHaveLength(0);
  });

  it("no answer for 20 s starts a second worker; a second 20 s rejects", async () => {
    const timers: Array<{ fn: () => void; ms: number; live: boolean }> = [];
    const clock: LoadClock = {
      setTimeout: (fn, ms) => { const t = { fn, ms, live: true }; timers.push(t); return t; },
      clearTimeout: (id) => { (id as { live: boolean }).live = false; },
      visible: () => true,
      onVisibility: () => () => undefined,
    };
    const f = kittenWorkerFactory();
    const e = createKittenEngine(MODEL, CTX, f.createWorker, clock);
    const p = e.load(() => undefined);
    expect(f.workers).toHaveLength(1);
    const t1 = timers.find((t) => t.live);
    expect(t1?.ms).toBe(LOAD_STALL_MS);
    t1?.fn();
    expect(f.workers[0].terminated).toBe(true);
    expect(f.workers).toHaveLength(2);
    timers.find((t) => t.live)?.fn();
    await expect(p).rejects.toThrow();
  });
});
