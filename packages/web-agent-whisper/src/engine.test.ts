import { describe, expect, it, vi } from "vitest";
import { createWhisperEngine } from "./engine.js";
import { LOAD_STALL_MS } from "./load-watchdog.js";
import type { LoadClock } from "./load-watchdog.js";
import type { WhisperEngineError, WorkerLike, WorkerRequest, WorkerResponse } from "./types.js";

function fakeWorker() {
  const posts: { msg: WorkerRequest; transfer?: Transferable[] }[] = [];
  const terminate = vi.fn();
  const w: WorkerLike = {
    postMessage: (msg, transfer) => { posts.push({ msg, transfer }); },
    onmessage: null,
    onerror: null,
    terminate,
  };
  const emit = (m: WorkerResponse): void => w.onmessage?.({ data: m } as MessageEvent<WorkerResponse>);
  return { w, posts, emit, terminate };
}

describe("createWhisperEngine", () => {
  it("loads once and reports loading", () => {
    const f = fakeWorker();
    const create = vi.fn(() => f.w);
    const e = createWhisperEngine("m/", "w/", create);
    void e.ensureLoaded();
    void e.ensureLoaded();
    expect(create).toHaveBeenCalledTimes(1);
    expect(f.posts.filter((p) => p.msg.type === "load")).toEqual([{ msg: { type: "load", modelUrl: "m/", wasmUrl: "w/" }, transfer: undefined }]);
    expect(e.isLoading()).toBe(true);
  });

  it("includes language on the load message when provided", () => {
    const f = fakeWorker();
    const e = createWhisperEngine("m/", "w/", () => f.w, "fr");
    void e.ensureLoaded();
    expect(f.posts.filter((p) => p.msg.type === "load")).toEqual([
      { msg: { type: "load", modelUrl: "m/", wasmUrl: "w/", language: "fr" }, transfer: undefined },
    ]);
  });

  it("tracks progress then resolves on ready", async () => {
    const f = fakeWorker();
    const e = createWhisperEngine("m/", "w/", () => f.w);
    const seen: number[] = [];
    e.onProgress((p) => seen.push(p));
    const p = e.ensureLoaded();
    f.emit({ type: "progress", pct: 30 });
    expect(e.percent()).toBe(30);
    expect(seen).toEqual([30]);
    f.emit({ type: "ready" });
    await p;
    expect(e.isLoading()).toBe(false);
  });

  it("rejects a load error with kind load and posts a second load on retry", async () => {
    const f = fakeWorker();
    const e = createWhisperEngine("m/", "w/", () => f.w);
    const p = e.ensureLoaded();
    f.emit({ type: "error", kind: "load", message: "Could not locate file" });
    await expect(p).rejects.toMatchObject({ kind: "load", message: expect.stringContaining("Could not locate file") });
    void e.ensureLoaded().catch(() => undefined);
    expect(f.posts.filter((x) => x.msg.type === "load")).toHaveLength(2);
  });

  it("transcribes a copy and leaves the caller's audio intact", async () => {
    const f = fakeWorker();
    const e = createWhisperEngine("m/", "w/", () => f.w);
    const l = e.ensureLoaded();
    f.emit({ type: "ready" });
    await l;
    const audio = Float32Array.from([0.1, 0.2, 0.3]);
    const t = e.transcribe(audio);
    await Promise.resolve();
    await Promise.resolve();
    const post = f.posts.find((x) => x.msg.type === "transcribe");
    expect(post?.msg).toMatchObject({ type: "transcribe", id: 1 });
    expect(post?.transfer).toHaveLength(1);
    expect(audio.length).toBe(3);
    expect(Array.from(audio)).toEqual(Array.from(Float32Array.from([0.1, 0.2, 0.3])));
    f.emit({ type: "result", id: 1, text: "hi" });
    await expect(t).resolves.toBe("hi");
  });

  it("rejects transcribe when the load fails", async () => {
    const f = fakeWorker();
    const e = createWhisperEngine("m/", "w/", () => f.w);
    const t = e.transcribe(new Float32Array(4));
    f.emit({ type: "error", kind: "load", message: "boom" });
    await expect(t).rejects.toMatchObject({ kind: "load" });
  });

  it("rejects an inference error with kind infer and does not reload", async () => {
    const f = fakeWorker();
    const e = createWhisperEngine("m/", "w/", () => f.w);
    const l = e.ensureLoaded();
    f.emit({ type: "ready" });
    await l;
    const t = e.transcribe(new Float32Array(4));
    await Promise.resolve();
    await Promise.resolve();
    f.emit({ type: "error", kind: "infer", id: 1, message: "bad" });
    const err = (await t.catch((x: unknown) => x)) as WhisperEngineError;
    expect(err.kind).toBe("infer");
    await e.ensureLoaded();
    expect(f.posts.filter((x) => x.msg.type === "load")).toHaveLength(1);
  });

  it("treats a worker onerror as a load failure", async () => {
    const f = fakeWorker();
    const e = createWhisperEngine("m/", "w/", () => f.w);
    const p = e.ensureLoaded();
    const preventDefault = vi.fn();
    f.w.onerror?.({ message: "script failed", preventDefault } as unknown as ErrorEvent);
    await expect(p).rejects.toMatchObject({ kind: "load" });
    expect(preventDefault).toHaveBeenCalledTimes(1);
  });

  it("dispose terminates the worker and rejects pending transcribes", async () => {
    const f = fakeWorker();
    const e = createWhisperEngine("m/", "w/", () => f.w);
    const l = e.ensureLoaded();
    f.emit({ type: "ready" });
    await l;
    const t = e.transcribe(new Float32Array(4));
    await Promise.resolve();
    await Promise.resolve();
    e.dispose();
    expect(f.terminate).toHaveBeenCalled();
    await expect(t).rejects.toBeTruthy();
  });

  it("no answer for 20 s starts a second worker; a second 20 s rejects", async () => {
    const timers: Array<{ fn: () => void; ms: number; live: boolean }> = [];
    const clock: LoadClock = {
      setTimeout: (fn, ms) => { const t = { fn, ms, live: true }; timers.push(t); return t; },
      clearTimeout: (id) => { (id as { live: boolean }).live = false; },
      visible: () => true,
      onVisibility: () => () => undefined,
    };
    const made = [fakeWorker(), fakeWorker()];
    let i = 0;
    const e = createWhisperEngine("m/", "w/", () => made[i++].w, undefined, undefined, clock);
    const p = e.ensureLoaded();
    expect(i).toBe(1);
    const t1 = timers.find((t) => t.live);
    expect(t1?.ms).toBe(LOAD_STALL_MS);
    t1?.fn();
    expect(made[0].terminate).toHaveBeenCalled();
    expect(i).toBe(2);
    timers.find((t) => t.live)?.fn();
    await expect(p).rejects.toMatchObject({ kind: "load" });
  });
});
