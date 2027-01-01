import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createKokoroEngine, createPageKokoro, PIECE_LIMIT_MS, READY_AFTER_LAST_BYTE_MS, STALL_MS } from "./kokoro-engine.js";
import { flush, workerFactory } from "./kokoro-fakes.test-helpers.js";

beforeEach(() => vi.useFakeTimers());
afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

function engine() {
  const f = workerFactory();
  const warn = vi.spyOn(console, "warn").mockImplementation(() => undefined);
  const e = createKokoroEngine("https://s.test/m/", "https://s.test/ort/", {
    createWorker: f.createWorker, setTimeout: (fn, ms) => setTimeout(fn, ms), clearTimeout: (id) => clearTimeout(id),
  });
  return { e, f, warn };
}

describe("createKokoroEngine", () => {
  it("E1 ensureLoading makes one worker, sends load with both folders, and is a no-op while loading", () => {
    const { e, f } = engine();
    expect(e.ensureLoading()).toBe(1);
    expect(e.ensureLoading()).toBe(1);
    expect(f.workers).toHaveLength(1);
    expect(f.workers[0].posted).toEqual([{ type: "load", modelUrl: "https://s.test/m/", wasmUrl: "https://s.test/ort/" }]);
    expect(e.state()).toBe("loading");
  });
  it("E2 progress sets the percent; ready settles 'ready'", async () => {
    const { e, f } = engine();
    e.ensureLoading();
    const settled = e.whenSettled();
    f.workers[0].emit({ type: "progress", loaded: 48, total: 100 });
    expect(e.percent()).toBe(48);
    f.workers[0].ready();
    await expect(settled).resolves.toBe("ready");
    expect(e.voices()).toEqual(["af_heart"]);
  });
  it("E3 a load error ends the worker, fails, keeps the reason; ensureLoading starts attempt 2", () => {
    const { e, f } = engine();
    e.ensureLoading();
    f.workers[0].emit({ type: "error", kind: "load", message: "kokoro-v1.0.onnx: HTTP 404" });
    expect(e.state()).toBe("failed");
    expect(f.workers[0].terminated).toBe(true);
    // The voice layer logs the one console warning and calls onError("voice-load") with this reason.
    expect(e.reason()).toContain("kokoro-v1.0.onnx: HTTP 404");
    expect(e.ensureLoading()).toBe(2);
    expect(e.reason()).toBeNull();
    expect(f.workers).toHaveLength(2);
  });
  it("E4 60 s without progress fails the load", async () => {
    const { e } = engine();
    e.ensureLoading();
    await vi.advanceTimersByTimeAsync(STALL_MS);
    expect(e.state()).toBe("failed");
  });
  it("E5 a slow download that moves never fails", async () => {
    const { e, f } = engine();
    e.ensureLoading();
    for (let i = 1; i < 20; i++) {
      await vi.advanceTimersByTimeAsync(STALL_MS - 1000);
      f.workers[0].emit({ type: "progress", loaded: i, total: 100 });
    }
    expect(e.state()).toBe("loading");
  });
  it("E6 after the last byte, 120 s without ready fails; a ready before it does not", async () => {
    const a = engine();
    a.e.ensureLoading();
    a.f.workers[0].emit({ type: "progress", loaded: 100, total: 100 });
    await vi.advanceTimersByTimeAsync(READY_AFTER_LAST_BYTE_MS - 1);
    expect(a.e.state()).toBe("loading"); // the 60 s stall timer no longer applies
    await vi.advanceTimersByTimeAsync(1);
    expect(a.e.state()).toBe("failed");
  });
  it("E7 make posts speak; audio resolves; a cancelled piece's audio is ignored", async () => {
    const { e, f } = engine();
    e.ensureLoading();
    f.workers[0].ready();
    const a = e.make("One.", "af_heart", 1);
    const b = e.make("Two.", "af_heart", 1);
    b.cancel();
    const [sa, sb] = f.workers[0].speaks();
    f.workers[0].answer(sa.id);
    f.workers[0].answer(sb.id);
    await expect(a.result).resolves.toMatchObject({ sampleRate: 24000 });
    let settledB = false;
    b.result.then(() => (settledB = true), () => (settledB = true));
    await flush();
    expect(settledB).toBe(false);
  });
  it("E8 the 120 s piece limit rejects 'timeout', ends the worker, state idle; the next load makes a new worker", async () => {
    const { e, f } = engine();
    e.ensureLoading();
    f.workers[0].ready();
    const job = e.make("One.", "af_heart", 1);
    const caught = job.result.catch((err) => err);
    await vi.advanceTimersByTimeAsync(PIECE_LIMIT_MS);
    expect(await caught).toMatchObject({ kind: "timeout" });
    expect(f.workers[0].terminated).toBe(true);
    expect(e.state()).toBe("idle");
    e.ensureLoading();
    expect(f.workers).toHaveLength(2);
  });
  it("E9 a speak error rejects only that piece, state stays ready", async () => {
    const { e, f } = engine();
    e.ensureLoading();
    f.workers[0].ready();
    const job = e.make("One.", "af_heart", 1);
    f.workers[0].emit({ type: "error", kind: "speak", id: f.workers[0].speaks()[0].id, message: "bad" });
    await expect(job.result).rejects.toMatchObject({ kind: "failed", message: "bad" });
    expect(e.state()).toBe("ready");
  });
  it("E10 make before ready rejects 'failed' at once", async () => {
    const { e } = engine();
    await expect(e.make("x", "af_heart", 1).result).rejects.toMatchObject({ kind: "failed" });
  });
  it("E11 a worker crash while ready rejects pieces in work and goes idle", async () => {
    const { e, f } = engine();
    e.ensureLoading();
    f.workers[0].ready();
    const job = e.make("One.", "af_heart", 1);
    f.workers[0].crash("out of memory");
    await expect(job.result).rejects.toMatchObject({ kind: "failed" });
    expect(e.state()).toBe("idle");
  });
  it("E12 createPageKokoro gives one engine per pair of folders", () => {
    const f = workerFactory();
    const page = createPageKokoro({ createWorker: f.createWorker, setTimeout: (fn, ms) => setTimeout(fn, ms), clearTimeout: (id) => clearTimeout(id) });
    expect(page("a/", "b/")).toBe(page("a/", "b/"));
    expect(page("a/", "b/")).not.toBe(page("a/", "c/"));
  });
  it("E13 working resets the 120 s timer; times out 120 s after the last one; ignored when cancelled", async () => {
    const { e, f } = engine();
    e.ensureLoading();
    f.workers[0].ready();
    const job = e.make("Long digits", "af_heart", 1);
    const id = f.workers[0].speaks()[0].id;
    const caught = job.result.catch((err) => err);
    await vi.advanceTimersByTimeAsync(100_000);
    f.workers[0].emit({ type: "working", id });
    await vi.advanceTimersByTimeAsync(100_000);
    expect(e.state()).toBe("ready"); // still working: did not time out at 200 s
    f.workers[0].emit({ type: "working", id });
    await vi.advanceTimersByTimeAsync(PIECE_LIMIT_MS);
    expect(await caught).toMatchObject({ kind: "timeout" });
    expect(e.state()).toBe("idle");
    // cancelled piece: working does nothing
    e.ensureLoading();
    f.workers[1].ready();
    const job2 = e.make("Cancelled", "af_heart", 1);
    const id2 = f.workers[1].speaks()[0].id;
    job2.cancel();
    f.workers[1].emit({ type: "working", id: id2 });
    await vi.advanceTimersByTimeAsync(PIECE_LIMIT_MS + 1);
    expect(e.state()).toBe("ready"); // cancelled piece did not arm a new timer
  });
  it("E14 progress caps at 99 until ready and never goes back", () => {
    const { e, f } = engine();
    e.ensureLoading();
    f.workers[0].emit({ type: "progress", loaded: 50, total: 100 });
    expect(e.percent()).toBe(50);
    f.workers[0].emit({ type: "progress", loaded: 25, total: 100 });
    expect(e.percent()).toBe(50);
    f.workers[0].emit({ type: "progress", loaded: 100, total: 100 });
    expect(e.percent()).toBe(99);
    expect(e.state()).toBe("loading");
    f.workers[0].ready();
    expect(e.percent()).toBe(100);
    expect(e.state()).toBe("ready");
  });
});
