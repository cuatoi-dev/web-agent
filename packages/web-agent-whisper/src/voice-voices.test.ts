import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { VoiceEngine, VoiceModel, VoiceRuntime } from "./runtime.types.js";
import { createSpeechGate } from "./voice-gate.js";
import { resetSpeechQueue } from "./voice-queue.js";
import { createVoiceCache, PIECE_LIMIT_MS } from "./voice-voices.js";

const OK = { content: '{"spoken":true}' };
const TIMEOUT = { content: "Speech timed out.", isError: true };

const MODEL = (id: string): VoiceModel => ({ id, runtime: "fake", dir: id, languages: ["en"], files: {} });
const CTX = { modelUrl: "https://s.test/m/", wasmUrl: "https://s.test/o/" };

class FakeEngine implements VoiceEngine {
  loads = 0;
  disposed = 0;
  made: string[] = [];
  private resolveLoad: (() => void) | null = null;
  private rejectLoad: ((e: Error) => void) | null = null;
  constructor(readonly model: VoiceModel, readonly hang: { value: boolean }) {}
  load(onPercent: (pct: number) => void): Promise<void> {
    this.loads += 1;
    onPercent(0);
    return new Promise<void>((resolve, reject) => {
      this.resolveLoad = () => {
        onPercent(100);
        resolve();
      };
      this.rejectLoad = reject;
    });
  }
  finishLoad(): void {
    this.resolveLoad?.();
    this.resolveLoad = null;
  }
  make(sentence: string, { signal }: { speed: number; signal: AbortSignal }): Promise<{ samples: Float32Array; sampleRate: number }> {
    this.made.push(sentence);
    if (!this.hang.value) return Promise.resolve({ samples: new Float32Array([0.5]), sampleRate: 24000 });
    return new Promise((_resolve, reject) => {
      signal.addEventListener("abort", () => reject(new Error("aborted")), { once: true });
    });
  }
  dispose(): void {
    this.disposed += 1;
    const reject = this.rejectLoad;
    this.rejectLoad = null;
    this.resolveLoad = null;
    reject?.(new Error("disposed"));
  }
}

function setup(over: { hang?: boolean } = {}) {
  const engines: FakeEngine[] = [];
  const onError = vi.fn();
  const hang = { value: over.hang === true };
  const runtime: VoiceRuntime = {
    id: "fake",
    createVoice(model: VoiceModel) {
      const e = new FakeEngine(model, hang);
      engines.push(e);
      return e;
    },
  };
  const cache = createVoiceCache({
    context: () => CTX,
    runtimeOf: () => runtime,
    player: () => ({ play: () => Promise.resolve({ kind: "end" as const }), setVolume: () => undefined }),
    setTimeout: (fn, ms) => setTimeout(fn, ms),
    clearTimeout: (id) => clearTimeout(id),
    rate: 1,
    onError,
    onChange: () => undefined,
  });
  return { cache, engines, onError, hang };
}

let warn: ReturnType<typeof vi.spyOn>;
beforeEach(() => { warn = vi.spyOn(console, "warn").mockImplementation(() => undefined); });
afterEach(() => { resetSpeechQueue(); vi.useRealTimers(); vi.restoreAllMocks(); });

describe("voice cache replacement", () => {
  it("a voice replaced while it loads is disposed silently: no warning, no onError", async () => {
    const { cache, engines, onError } = setup();
    const a = cache.acquire(MODEL("a"));
    const loadingA = cache.load(a);
    cache.touch(a);
    const b = cache.acquire(MODEL("b"));
    const loadingB = cache.load(b);
    engines[1].finishLoad();
    await loadingB;
    cache.touch(b);
    // a third voice needs room: the voice unused longest (a, still loading) goes
    const c = cache.acquire(MODEL("c"));
    expect(engines[0].disposed).toBe(1);
    expect(cache.get("a")).toBeUndefined();
    expect(cache.get("b")).toBeDefined();
    expect(cache.get("c")).toBe(c);
    await expect(loadingA).resolves.toBeUndefined(); // its late "disposed" answer is not a failure
    expect(warn).not.toHaveBeenCalled();
    expect(onError).not.toHaveBeenCalled();
  });

  it("a voice a running say waits for is in use and is not replaced", async () => {
    const { cache, engines } = setup();
    const a = cache.acquire(MODEL("a"));
    const loadingA = cache.load(a);
    cache.touch(a);
    a.inUse = true; // a `say` waits for this voice's load
    const b = cache.acquire(MODEL("b"));
    const loadingB = cache.load(b);
    engines[1].finishLoad();
    await loadingB;
    cache.touch(b);
    cache.acquire(MODEL("c"));
    expect(engines[0].disposed).toBe(0);
    expect(engines[1].disposed).toBe(1);
    expect(cache.get("a")).toBe(a);
    expect(cache.get("b")).toBeUndefined();
    engines[0].finishLoad();
    await loadingA;
  });
});

describe("the 120 s piece limit of the voice layer", () => {
  it("times out, disposes the engine and loads again at the next sentence", async () => {
    vi.useFakeTimers();
    const { cache, engines, onError, hang } = setup({ hang: true });
    const rec = cache.acquire(MODEL("a"));
    const load = cache.load(rec);
    engines[0].finishLoad();
    await load;
    const gate = createSpeechGate("s1", new AbortController().signal, () => undefined);
    const box: { done: boolean; value?: unknown } = { done: false };
    void cache.speak(rec, "Hello.", "en", gate).then((v) => {
      box.done = true;
      box.value = v;
    });
    await vi.advanceTimersByTimeAsync(PIECE_LIMIT_MS - 1);
    expect(box.done).toBe(false);
    await vi.advanceTimersByTimeAsync(1);
    await Promise.resolve();
    expect(box.value).toEqual(TIMEOUT);
    expect(onError).toHaveBeenCalledWith({ code: "timeout", message: "Speech timed out." });
    expect(engines[0].disposed).toBe(1);
    expect(cache.get("a")).toBeUndefined();
    gate.close();

    // the next sentence builds the engine again and loads it again
    hang.value = false;
    const next = cache.acquire(MODEL("a"));
    expect(engines).toHaveLength(2);
    const load2 = cache.load(next);
    engines[1].finishLoad();
    await load2;
    const gate2 = createSpeechGate("s1", new AbortController().signal, () => undefined);
    await expect(cache.speak(next, "Again.", "en", gate2)).resolves.toEqual(OK);
    gate2.close();
  });
});
