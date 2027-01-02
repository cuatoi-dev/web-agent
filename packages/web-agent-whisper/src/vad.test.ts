import { describe, expect, it, vi } from "vitest";
import { LOAD_STALL_MS } from "./load-watchdog.js";
import type { LoadClock } from "./load-watchdog.js";
import { createSpeechDetector } from "./vad.js";
import type { VadWorkerLike, VadWorkerRequest, VadWorkerResponse } from "./types.js";

function setup() {
  const posts: VadWorkerRequest[] = [];
  const terminate = vi.fn();
  const w: VadWorkerLike = {
    postMessage: (m) => { posts.push(m); },
    onmessage: null,
    onerror: null,
    terminate,
  };
  const create = vi.fn(() => w);
  const det = createSpeechDetector("m/", "o/", create);
  const send = (m: VadWorkerResponse): void => w.onmessage?.({ data: m } as MessageEvent<VadWorkerResponse>);
  return { w, terminate, posts, det, send, create };
}

describe("createSpeechDetector", () => {
  it("posts load once and resolves on ready", async () => {
    const s = setup();
    const a = s.det.ensureLoaded();
    const b = s.det.ensureLoaded();
    expect(a).toBe(b);
    expect(s.posts).toEqual([{ type: "load", modelUrl: "m/", wasmUrl: "o/" }]);
    s.send({ type: "ready" });
    await expect(a).resolves.toBeUndefined();
  });

  it("rejects on a load error and posts load again on the next call", async () => {
    const s = setup();
    const a = s.det.ensureLoaded();
    s.send({ type: "error", message: "boom" });
    await expect(a).rejects.toThrow("boom");
    void s.det.ensureLoaded();
    expect(s.posts.filter((p) => p.type === "load")).toHaveLength(2);
  });

  it("treats a worker error event as a load error", async () => {
    const s = setup();
    const a = s.det.ensureLoaded();
    const preventDefault = vi.fn();
    s.w.onerror?.({ message: "crashed", preventDefault } as unknown as ErrorEvent);
    await expect(a).rejects.toThrow("crashed");
    // A handled worker error must not also reach the page as an uncaught error.
    expect(preventDefault).toHaveBeenCalledTimes(1);
  });

  it("sends a copy of the samples, also before the load is done", () => {
    const s = setup();
    const x = new Float32Array([1, 2, 3]);
    s.det.post(x, 48000);
    const m = s.posts[0];
    expect(m.type).toBe("audio");
    if (m.type !== "audio") return;
    expect(m.sampleRate).toBe(48000);
    expect(Array.from(m.samples)).toEqual([1, 2, 3]);
    expect(m.samples).not.toBe(x);
    expect(x.length).toBe(3);
  });

  it("delivers frames, and stops after unsubscribe", () => {
    const s = setup();
    const got: number[] = [];
    const off = s.det.onFrame((f) => got.push(f.score));
    void s.det.ensureLoaded(); // creates the worker
    s.send({ type: "frame", samples: new Float32Array(512), score: 0.9 });
    off();
    s.send({ type: "frame", samples: new Float32Array(512), score: 0.1 });
    expect(got).toEqual([0.9]);
  });

  it("terminates the worker on dispose and delivers nothing after", () => {
    const s = setup();
    const got: number[] = [];
    s.det.onFrame((f) => got.push(f.score));
    void s.det.ensureLoaded();
    s.det.dispose();
    expect(s.terminate).toHaveBeenCalled();
    s.send({ type: "frame", samples: new Float32Array(512), score: 0.5 });
    expect(got).toEqual([]);
  });

  it("no answer for 20 s starts a second worker and replays early samples; a second 20 s rejects", async () => {
    const timers: Array<{ fn: () => void; ms: number; live: boolean }> = [];
    const clock: LoadClock = {
      setTimeout: (fn, ms) => { const t = { fn, ms, live: true }; timers.push(t); return t; },
      clearTimeout: (id) => { (id as { live: boolean }).live = false; },
      visible: () => true,
      onVisibility: () => () => undefined,
    };
    const made: Array<{ posts: VadWorkerRequest[]; terminate: ReturnType<typeof vi.fn> }> = [];
    const create = (): VadWorkerLike => {
      const posts: VadWorkerRequest[] = [];
      const terminate = vi.fn();
      made.push({ posts, terminate });
      return { postMessage: (m) => { posts.push(m); }, onmessage: null, onerror: null, terminate };
    };
    const det = createSpeechDetector("m/", "o/", create, clock);
    const p = det.ensureLoaded();
    det.post(new Float32Array([4, 5]), 16000);
    expect(made).toHaveLength(1);
    const t1 = timers.find((t) => t.live);
    expect(t1?.ms).toBe(LOAD_STALL_MS);
    t1?.fn();
    expect(made[0].terminate).toHaveBeenCalled();
    expect(made).toHaveLength(2);
    expect(made[1].posts.map((m) => m.type)).toEqual(["load", "audio"]);
    timers.find((t) => t.live)?.fn();
    await expect(p).rejects.toThrow();
  });
});
