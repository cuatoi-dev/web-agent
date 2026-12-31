import { afterEach, describe, expect, it, vi } from "vitest";
import { startCapture } from "./capture.js";
import type { CaptureDeps } from "./types.js";

interface FakeGraph {
  ctx: {
    sampleRate: number; state: string; destination: object;
    audioWorklet: { addModule: ReturnType<typeof vi.fn> };
    createMediaStreamSource: ReturnType<typeof vi.fn>;
    close: ReturnType<typeof vi.fn>;
    resume: ReturnType<typeof vi.fn>;
  };
  node: { port: { onmessage: ((e: { data: Float32Array }) => void) | null }; connect: ReturnType<typeof vi.fn>; disconnect: ReturnType<typeof vi.fn> };
  source: { connect: ReturnType<typeof vi.fn>; disconnect: ReturnType<typeof vi.fn> };
}

function setup(opts: { gum?: () => Promise<MediaStream>; addModule?: () => Promise<void> } = {}) {
  const listeners: Record<string, () => void> = {};
  const track = {
    readyState: "live",
    stop: vi.fn(function (this: { readyState: string }) { this.readyState = "ended"; }),
    addEventListener: vi.fn((t: string, l: () => void) => { listeners[t] = l; }),
    removeEventListener: vi.fn((t: string) => { delete listeners[t]; }),
  };
  const stream = { getAudioTracks: () => [track], getTracks: () => [track] } as unknown as MediaStream;
  const graphs: FakeGraph[] = [];
  const createContext = vi.fn(() => {
    const source = { connect: vi.fn(), disconnect: vi.fn() };
    const node = { port: { onmessage: null }, connect: vi.fn(), disconnect: vi.fn() };
    const ctx = {
      sampleRate: 44100,
      state: "running",
      destination: {},
      audioWorklet: { addModule: vi.fn(opts.addModule ?? (() => Promise.resolve())) },
      createMediaStreamSource: vi.fn(() => source),
      close: vi.fn(() => Promise.resolve()),
      resume: vi.fn(() => Promise.resolve()),
    };
    graphs.push({ ctx, node, source });
    return ctx as unknown as AudioContext;
  });
  const createNode = vi.fn(() => graphs[graphs.length - 1].node as unknown as AudioWorkletNode);
  const gum = vi.fn(opts.gum ?? (() => Promise.resolve(stream)));
  const deps: CaptureDeps = {
    getUserMedia: gum,
    createAudioContext: createContext,
    createWorkletNode: createNode,
    workletUrl: () => "http://h.test/w.js",
  };
  return { deps, createContext, createNode, gum, track, graphs, listeners, stream };
}

const named = (name: string): Error => Object.assign(new Error(name), { name });
const first = (s: ReturnType<typeof setup>): FakeGraph => s.graphs[0];

afterEach(() => { vi.useRealTimers(); });

describe("startCapture", () => {
  it("asks for one noise-suppressed, gain-controlled channel, with echo cancellation off", async () => {
    const s = setup();
    await startCapture(s.deps);
    expect(s.gum).toHaveBeenCalledWith({
      audio: { channelCount: 1, echoCancellation: false, noiseSuppression: true, autoGainControl: true },
    });
  });

  it("creates the default audio context with no output device", async () => {
    const seen: unknown[] = [];
    class FakeContext {
      sampleRate = 48000;
      state = "running";
      destination = {};
      audioWorklet = { addModule: () => Promise.resolve() };
      constructor(options?: unknown) { seen.push(options); }
      createMediaStreamSource() { return { connect: () => undefined, disconnect: () => undefined }; }
      close() { return Promise.resolve(); }
    }
    vi.stubGlobal("AudioContext", FakeContext);
    try {
      const s = setup();
      const cap = await startCapture({
        getUserMedia: s.gum,
        createWorkletNode: () => ({ port: {}, connect: () => undefined, disconnect: () => undefined }) as unknown as AudioWorkletNode,
        workletUrl: () => "http://h.test/w.js",
      });
      await cap.stop();
    } finally {
      vi.unstubAllGlobals();
    }
    expect(seen).toEqual([{ sinkId: { type: "none" } }]);
  });

  it("maps a missing device to no-mic and any other failure to mic-blocked", async () => {
    for (const [name, code] of [
      ["NotFoundError", "no-mic"], ["OverconstrainedError", "no-mic"],
      ["NotAllowedError", "mic-blocked"], ["AbortError", "mic-blocked"],
    ] as const) {
      const s = setup({ gum: () => Promise.reject(named(name)) });
      await expect(startCapture(s.deps)).rejects.toMatchObject({ code });
    }
  });

  it("loads the worklet, then makes the node, and reports the device rate", async () => {
    const s = setup();
    const cap = await startCapture(s.deps);
    const g = first(s);
    expect(g.ctx.audioWorklet.addModule).toHaveBeenCalledWith("http://h.test/w.js");
    expect(s.createNode).toHaveBeenCalledWith(g.ctx, "web-agent-capture");
    expect(s.createContext).toHaveBeenCalledWith();
    expect(cap.sampleRate).toBe(44100);
    expect(g.source.connect).toHaveBeenCalledWith(g.node);
    expect(g.node.connect).toHaveBeenCalledWith(g.ctx.destination);
  });

  it("delivers worklet samples to listeners until unsubscribed", async () => {
    const s = setup();
    const cap = await startCapture(s.deps);
    const got: number[] = [];
    const off = cap.onSamples((x) => got.push(x[0]));
    first(s).node.port.onmessage?.({ data: new Float32Array([5]) });
    off();
    first(s).node.port.onmessage?.({ data: new Float32Array([6]) });
    expect(got).toEqual([5]);
  });

  it("reports no-mic when a track ends", async () => {
    const s = setup();
    const cap = await startCapture(s.deps);
    const codes: string[] = [];
    cap.onError((c) => codes.push(c));
    s.listeners.ended();
    expect(codes).toEqual(["no-mic"]);
  });

  it("stop() ends every track, closes the context and can be called twice", async () => {
    const s = setup();
    const cap = await startCapture(s.deps);
    await cap.stop();
    const g = first(s);
    expect(s.track.readyState).toBe("ended");
    expect(g.ctx.close).toHaveBeenCalledTimes(1);
    expect(g.node.disconnect).toHaveBeenCalled();
    expect(g.source.disconnect).toHaveBeenCalled();
    await expect(cap.stop()).resolves.toBeUndefined();
    expect(g.ctx.close).toHaveBeenCalledTimes(1);
  });

  it("releases the microphone when the worklet fails to load", async () => {
    const s = setup({ addModule: () => Promise.reject(new Error("no worklet")) });
    await expect(startCapture(s.deps)).rejects.toThrow("no worklet");
    expect(s.track.readyState).toBe("ended");
    expect(first(s).ctx.close).toHaveBeenCalled();
  });
});

describe("the stall guard", () => {
  it("replaces the context once, on the same stream, when no sample arrives for 1 s", async () => {
    vi.useFakeTimers();
    const s = setup();
    const cap = await startCapture(s.deps);
    const got: number[] = [];
    cap.onSamples((x) => got.push(x[0]));
    await vi.advanceTimersByTimeAsync(999);
    expect(s.createContext).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(2);
    expect(s.createContext).toHaveBeenCalledTimes(2);
    expect(first(s).ctx.close).toHaveBeenCalledTimes(1);
    expect(s.gum).toHaveBeenCalledTimes(1); // the same stream: the microphone is not opened again
    expect(s.graphs[1].ctx.createMediaStreamSource).toHaveBeenCalledWith(s.stream);
    s.graphs[1].node.port.onmessage?.({ data: new Float32Array([7]) });
    expect(got).toEqual([7]);
    await vi.advanceTimersByTimeAsync(10_000); // a second stall does nothing: once only
    expect(s.createContext).toHaveBeenCalledTimes(2);
    await cap.stop();
    expect(s.graphs[1].ctx.close).toHaveBeenCalledTimes(1);
    expect(s.track.readyState).toBe("ended");
  });

  it("also replaces the context when the samples stop after the first ones", async () => {
    vi.useFakeTimers();
    const s = setup();
    await startCapture(s.deps);
    first(s).node.port.onmessage?.({ data: new Float32Array(1) });
    await vi.advanceTimersByTimeAsync(500);
    first(s).node.port.onmessage?.({ data: new Float32Array(1) });
    await vi.advanceTimersByTimeAsync(900);
    expect(s.createContext).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(200);
    expect(s.createContext).toHaveBeenCalledTimes(2);
  });

  it("does nothing while samples keep arriving", async () => {
    vi.useFakeTimers();
    const s = setup();
    await startCapture(s.deps);
    for (let i = 0; i < 30; i += 1) {
      first(s).node.port.onmessage?.({ data: new Float32Array(1) });
      await vi.advanceTimersByTimeAsync(100);
    }
    expect(s.createContext).toHaveBeenCalledTimes(1);
  });

  it("stops watching after the start, so a quiet microphone later is left alone", async () => {
    vi.useFakeTimers();
    const s = setup();
    await startCapture(s.deps);
    for (let i = 0; i < 40; i += 1) {
      first(s).node.port.onmessage?.({ data: new Float32Array(1) });
      await vi.advanceTimersByTimeAsync(100);
    }
    await vi.advanceTimersByTimeAsync(5000);
    expect(s.createContext).toHaveBeenCalledTimes(1);
  });

  it("does not replace the context after stop()", async () => {
    vi.useFakeTimers();
    const s = setup();
    const cap = await startCapture(s.deps);
    await cap.stop();
    await vi.advanceTimersByTimeAsync(5000);
    expect(s.createContext).toHaveBeenCalledTimes(1);
  });
});
