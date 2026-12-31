import { describe, expect, it, vi } from "vitest";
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
});
