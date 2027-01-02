import { describe, expect, it, vi } from "vitest";
import type { VoiceContext, VoiceModel } from "../runtime.types.js";
import { LOAD_STALL_MS } from "../load-watchdog.js";
import type { LoadClock } from "../load-watchdog.js";
import { createPocketEngine, DEFAULT_SPEAKERS } from "./engine.js";
import { pocketWorkerFactory } from "./pocket-fakes.test-helpers.js";

const VI_MODEL: VoiceModel = {
  id: "pocket-vi",
  runtime: "pocket",
  dir: "pocket-vi",
  languages: ["vi"],
  files: {
    model: { path: "tiny-voca-vi-v0.2.3-hnvocos-fp16.onnx", sha256: "a".repeat(64) },
    g2p: { path: "g2p.js", sha256: "b".repeat(64) },
    lexicon: { path: "en_lexicon.js", sha256: "c".repeat(64) },
  },
};

const ZH_MODEL: VoiceModel = {
  id: "pocket-zh",
  runtime: "pocket",
  dir: "pocket-zh",
  languages: ["zh"],
  files: {
    model: { path: "model_fp16.onnx", sha256: "d".repeat(64) },
    g2p: { path: "g2p.js", sha256: "e".repeat(64) },
    normalize: { path: "normalize.js", sha256: "f".repeat(64) },
  },
};

const CTX: VoiceContext = {
  modelUrl: "https://s.test/web-agent-whisper/models/",
  wasmUrl: "https://s.test/web-agent-whisper/ort/",
};

describe("createPocketEngine", () => {
  it("sends folders, files, language and default speaker for vi and zh", async () => {
    const f = pocketWorkerFactory();
    const e = createPocketEngine(VI_MODEL, CTX, f.createWorker);
    const pct: number[] = [];
    const p = e.load((v) => pct.push(v));
    expect(f.workers[0].posted[0]).toEqual({
      type: "load",
      modelUrl: CTX.modelUrl,
      wasmUrl: CTX.wasmUrl,
      dir: "pocket-vi",
      language: "vi",
      files: VI_MODEL.files,
      speaker: DEFAULT_SPEAKERS.vi,
    });
    f.workers[0].emit({ type: "progress", loaded: 50, total: 100 });
    f.workers[0].emit({ type: "ready", speaker: "female" });
    await p;
    expect(pct).toEqual([50, 100]);
    await e.load(() => undefined);
    expect(f.workers).toHaveLength(1);

    const zf = pocketWorkerFactory();
    void createPocketEngine(ZH_MODEL, CTX, zf.createWorker).load(() => undefined);
    expect(zf.workers[0].posted[0]).toMatchObject({ language: "zh", speaker: DEFAULT_SPEAKERS.zh });
  });

  it("passes the configured speaker from voices option", () => {
    const f = pocketWorkerFactory();
    void createPocketEngine(VI_MODEL, { ...CTX, speaker: "male" }, f.createWorker).load(() => undefined);
    expect(f.workers[0].posted[0]).toMatchObject({ speaker: "male" });
  });

  it("makes one sentence: posts speak, resolves with samples and rate", async () => {
    const f = pocketWorkerFactory();
    const e = createPocketEngine(VI_MODEL, CTX, f.createWorker);
    const load = e.load(() => undefined);
    f.workers[0].emit({ type: "ready", speaker: "female" });
    await load;
    const p = e.make("Xin chào.", { speed: 1.1, signal: new AbortController().signal });
    await Promise.resolve();
    expect(f.workers[0].speaks()).toEqual([{ type: "speak", id: 1, text: "Xin chào.", speed: 1.1 }]);
    f.workers[0].emit({ type: "audio", id: 1, samples: new Float32Array([0.5]), sampleRate: 24000 });
    await expect(p).resolves.toEqual({ samples: new Float32Array([0.5]), sampleRate: 24000 });
  });

  it("abort rejects the piece; dispose terminates the worker and rejects pending work", async () => {
    const f = pocketWorkerFactory();
    const e = createPocketEngine(VI_MODEL, CTX, f.createWorker);
    const load = e.load(() => undefined);
    f.workers[0].emit({ type: "ready", speaker: "female" });
    await load;
    const c = new AbortController();
    const aborted = e.make("Một.", { speed: 1, signal: c.signal });
    c.abort();
    await expect(aborted).rejects.toThrow("aborted");
    const pending = e.make("Hai.", { speed: 1, signal: new AbortController().signal });
    e.dispose();
    expect(f.workers[0].terminated).toBe(true);
    await expect(pending).rejects.toThrow("disposed");
  });

  it("a load error rejects with the worker's message, and the next load starts a new worker", async () => {
    const f = pocketWorkerFactory();
    const e = createPocketEngine(VI_MODEL, CTX, f.createWorker);
    const first = e.load(() => undefined);
    f.workers[0].emit({ type: "error", kind: "load", message: "g2p.js is damaged" });
    await expect(first).rejects.toThrow("g2p.js is damaged");
    const second = e.load(() => undefined);
    expect(f.workers).toHaveLength(2);
    f.workers[1].emit({ type: "ready", speaker: "female" });
    await expect(second).resolves.toBeUndefined();
  });

  it("a crash of the worker rejects the load", async () => {
    const f = pocketWorkerFactory();
    const e = createPocketEngine(VI_MODEL, CTX, f.createWorker);
    const p = e.load(() => undefined);
    f.workers[0].onerror?.({ message: "worker died", preventDefault: vi.fn() } as unknown as ErrorEvent);
    await expect(p).rejects.toThrow("worker died");
  });

  it("allows vi without optional lexicon, and rejects zh without normalize or missing model/g2p/language", async () => {
    const f = pocketWorkerFactory();
    const noLex = createPocketEngine(
      { ...VI_MODEL, files: { model: VI_MODEL.files.model, g2p: VI_MODEL.files.g2p } },
      CTX,
      f.createWorker,
    );
    void noLex.load(() => undefined);
    expect(f.workers).toHaveLength(1);
    expect(f.workers[0].posted[0]).toMatchObject({
      type: "load",
      language: "vi",
      files: { model: VI_MODEL.files.model, g2p: VI_MODEL.files.g2p },
    });

    const f2 = pocketWorkerFactory();
    const noNorm = createPocketEngine(
      { ...ZH_MODEL, files: { model: ZH_MODEL.files.model, g2p: ZH_MODEL.files.g2p } },
      CTX,
      f2.createWorker,
    );
    await expect(noNorm.load(() => undefined)).rejects.toThrow('no file "normalize"');

    const badLang = createPocketEngine({ ...VI_MODEL, languages: ["fr"] }, CTX, f2.createWorker);
    await expect(badLang.load(() => undefined)).rejects.toThrow('not "fr"');
    expect(f2.workers).toHaveLength(0);
  });

  it("no answer for 20 s starts a second worker; a second 20 s rejects", async () => {
    const timers: Array<{ fn: () => void; ms: number; live: boolean }> = [];
    const clock: LoadClock = {
      setTimeout: (fn, ms) => { const t = { fn, ms, live: true }; timers.push(t); return t; },
      clearTimeout: (id) => { (id as { live: boolean }).live = false; },
      visible: () => true,
      onVisibility: () => () => undefined,
    };
    const f = pocketWorkerFactory();
    const e = createPocketEngine(VI_MODEL, CTX, f.createWorker, clock);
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
