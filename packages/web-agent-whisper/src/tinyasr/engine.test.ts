import { describe, expect, it, vi } from "vitest";
import type { RuntimeContext, SttModel } from "../runtime.types.js";
import { LOAD_STALL_MS } from "../load-watchdog.js";
import type { LoadClock } from "../load-watchdog.js";
import { createTinyasrEngine } from "./engine.js";
import type { TinyasrRequest, TinyasrResponse, TinyasrWorkerLike } from "./tinyasr.types.js";

const MODEL: SttModel = { id: "tinyasr-vi", runtime: "tinyasr", dir: "tinyasr-vi", languages: ["vi"], files: { model: { path: "vi.tzf.gz", sha256: "c".repeat(64) } } };
const CTX: RuntimeContext = {
  modelUrl: "https://s.test/w/models/", runtimeUrl: "https://s.test/w/runtimes/tinyasr/tinyasr.wasm", runtimeSha256: "d".repeat(64),
  vadUrl: "https://s.test/w/models/silero-vad/silero_vad_v5.onnx", language: "vi", words: Array.from({ length: 25 }, (_, i) => `w${i}`),
};

function workers() {
  const made: { posts: TinyasrRequest[]; send(m: TinyasrResponse): void; terminate: ReturnType<typeof vi.fn> }[] = [];
  const create = (): TinyasrWorkerLike => {
    const posts: TinyasrRequest[] = [];
    const terminate = vi.fn();
    const w: TinyasrWorkerLike = { postMessage: (m) => { posts.push(m); }, onmessage: null, onerror: null, terminate };
    made.push({ posts, send: (m) => w.onmessage?.({ data: m } as MessageEvent<TinyasrResponse>), terminate });
    return w;
  };
  return { made, create };
}

describe("TinyASR engine (page)", () => {
  it("sends the absolute file addresses and at most 20 words, and tidies the text", async () => {
    const w = workers();
    const e = createTinyasrEngine(MODEL, CTX, w.create);
    const pct: number[] = [];
    const loaded = e.load((p) => pct.push(p));
    expect(w.made[0].posts[0]).toMatchObject({
      type: "load", modelUrl: "https://s.test/w/models/tinyasr-vi/vi.tzf.gz", language: "vi",
      words: Array.from({ length: 20 }, (_, i) => `w${i}`).join("\n"),
    });
    w.made[0].send({ type: "progress", pct: 50 });
    w.made[0].send({ type: "ready" });
    await loaded;
    expect(pct).toEqual([50]);
    const text = e.transcribe(new Float32Array(3));
    await Promise.resolve();
    w.made[0].send({ type: "result", id: 1, text: "Người bệnh cũng đã từng tới..." });
    expect(await text).toBe("Người bệnh cũng đã từng tới");
  });
  it("after a fatal error the next call loads again in a new worker", async () => {
    const w = workers();
    const e = createTinyasrEngine(MODEL, CTX, w.create);
    const loaded = e.load(() => undefined);
    w.made[0].send({ type: "ready" });
    await loaded;
    const first = e.transcribe(new Float32Array(3));
    await Promise.resolve();
    w.made[0].send({ type: "error", kind: "infer", id: 1, message: "unreachable", fatal: true });
    await expect(first).rejects.toThrow("unreachable");
    expect(w.made[0].terminate).toHaveBeenCalled();
    void e.transcribe(new Float32Array(3));
    expect(w.made).toHaveLength(2);
    expect(w.made[1].posts[0].type).toBe("load");
  });
  it("a models.json without runtimes.tinyasr is a load error that names the fix", async () => {
    const e = createTinyasrEngine(MODEL, { ...CTX, runtimeSha256: null }, workers().create);
    await expect(e.load(() => undefined)).rejects.toThrow("run web-agent-whisper copy-assets");
  });
  it("E1 a worker that never answers is replaced after 20 s; the second worker's ready resolves the load", async () => {
    const timers: Array<{ fn: () => void; ms: number; live: boolean }> = [];
    const clock: LoadClock = {
      setTimeout: (fn, ms) => { const t = { fn, ms, live: true }; timers.push(t); return t; },
      clearTimeout: (id) => { (id as { live: boolean }).live = false; },
      visible: () => true,
      onVisibility: () => () => undefined,
    };
    const w = workers();
    const e = createTinyasrEngine(MODEL, CTX, w.create, clock);
    const loaded = e.load(() => undefined);
    expect(w.made).toHaveLength(1);
    const first = timers.find((t) => t.live);
    expect(first?.ms).toBe(LOAD_STALL_MS);
    first?.fn();
    expect(w.made[0].terminate).toHaveBeenCalled();
    expect(w.made).toHaveLength(2);
    w.made[1].send({ type: "ready" });
    await expect(loaded).resolves.toBeUndefined();
  });
  it("E2 a message of the first worker after the limit changes nothing", async () => {
    const timers: Array<{ fn: () => void; ms: number; live: boolean }> = [];
    const clock: LoadClock = {
      setTimeout: (fn, ms) => { const t = { fn, ms, live: true }; timers.push(t); return t; },
      clearTimeout: (id) => { (id as { live: boolean }).live = false; },
      visible: () => true,
      onVisibility: () => () => undefined,
    };
    const w = workers();
    const e = createTinyasrEngine(MODEL, CTX, w.create, clock);
    let done = false;
    const loaded = e.load(() => undefined).then(() => { done = true; });
    timers.find((t) => t.live)?.fn();
    w.made[0].send({ type: "ready" });
    await Promise.resolve();
    await Promise.resolve();
    expect(done).toBe(false);
    w.made[1].send({ type: "ready" });
    await loaded;
    expect(done).toBe(true);
  });
});
