import { describe, expect, it, vi } from "vitest";
import { createSpeechEngines, engineFromRuntime } from "./speech-engines.js";
import type { SttEngine } from "./runtime.types.js";
import type { SpeechChoice } from "./speech.types.js";
import type { WhisperEngine } from "./types.js";

interface Fake extends WhisperEngine { language: string | undefined; disposed: ReturnType<typeof vi.fn>; finish(): void; fail(): void }

function fakeEngine(choice: SpeechChoice): Fake {
  let settle: { resolve: () => void; reject: (e: Error) => void } | null = null;
  let loaded: Promise<void> | null = null;
  const dispose = vi.fn();
  return {
    language: choice.language,
    ensureLoaded: vi.fn(() => (loaded ??= new Promise<void>((resolve, reject) => { settle = { resolve, reject }; }))),
    isLoading: () => settle !== null,
    percent: () => 0,
    isStarting: () => false,
    onProgress: () => () => undefined,
    transcribe: vi.fn(() => Promise.resolve(`text in ${choice.language}`)),
    dispose,
    disposed: dispose,
    finish() { settle?.resolve(); settle = null; },
    fail() { settle?.reject(new Error("load")); settle = null; loaded = null; },
  };
}

function setup() {
  let language = "en";
  const made: Fake[] = [];
  const choose = (): SpeechChoice => ({ modelUrl: "m/", wasmUrl: "w/", language, model: null, runtime: null, ctx: null });
  const engines = createSpeechEngines(choose, (c) => { const f = fakeEngine(c); made.push(f); return f; });
  return { engines, made, setLanguage: (l: string) => { language = l; } };
}

describe("createSpeechEngines", () => {
  it("keeps the language it chose until reselect()", async () => {
    const s = setup();
    void s.engines.ensureLoaded();
    s.setLanguage("vi");
    s.made[0].finish();
    expect(await s.engines.transcribe(new Float32Array(1))).toBe("text in en");
    s.engines.reselect();
    void s.engines.ensureLoaded();
    expect(s.made.map((m) => m.language)).toEqual(["en", "vi"]);
  });
  it("disposes the old engine only when the new one has loaded", async () => {
    const s = setup();
    const first = s.engines.ensureLoaded();
    s.made[0].finish();
    await first;
    s.setLanguage("vi");
    s.engines.reselect();
    const second = s.engines.ensureLoaded();
    expect(s.made[0].disposed).not.toHaveBeenCalled();
    s.made[1].finish();
    await second;
    expect(s.made[0].disposed).toHaveBeenCalledTimes(1);
    expect(s.made[1].disposed).not.toHaveBeenCalled();
  });
  it("keeps the old engine when the new one fails to load, and reuses an engine for the same choice", async () => {
    const s = setup();
    const first = s.engines.ensureLoaded();
    s.made[0].finish();
    await first;
    s.setLanguage("vi");
    s.engines.reselect();
    const second = s.engines.ensureLoaded();
    s.made[1].fail();
    await expect(second).rejects.toThrow("load");
    expect(s.made[0].disposed).not.toHaveBeenCalled();
    s.setLanguage("en");
    s.engines.reselect();
    await s.engines.ensureLoaded();
    expect(s.made).toHaveLength(2); // "en" again: the loaded engine, no new one
  });
  it("waits for models.json when the choice is not known yet", async () => {
    let answer!: (c: SpeechChoice) => void;
    const create = vi.fn(fakeEngine);
    const engines = createSpeechEngines(() => new Promise<SpeechChoice>((r) => { answer = r; }), create);
    const text = engines.transcribe(new Float32Array(1));
    expect(create).not.toHaveBeenCalled();
    answer({ modelUrl: "m/", wasmUrl: "w/", language: "zh", model: null, runtime: null, ctx: null });
    expect(await text).toBe("text in zh");
  });
});

describe("engineFromRuntime", () => {
  it("loads once, reports the percent, and loads again after a failed call", async () => {
    let calls = 0;
    const dispose = vi.fn();
    const rt: SttEngine = {
      load: vi.fn((onPercent: (p: number) => void) => { calls++; onPercent(40); return Promise.resolve(); }),
      transcribe: vi.fn(() => Promise.reject(new Error("trap"))),
      dispose,
    };
    const e = engineFromRuntime(rt);
    const seen: number[] = [];
    e.onProgress((p) => seen.push(p));
    await e.ensureLoaded();
    await e.ensureLoaded();
    expect(calls).toBe(1);
    expect(seen).toEqual([40, 100]);
    expect(e.isLoading()).toBe(false);
    await expect(e.transcribe(new Float32Array(1))).rejects.toThrow("trap");
    await expect(e.transcribe(new Float32Array(1))).rejects.toThrow("trap");
    expect(calls).toBe(2); // the failed call asked for a load again
    e.dispose();
    expect(dispose).toHaveBeenCalledTimes(1);
  });

  it("a cancel ends a running transcription's engine and the next use makes a new one; during a load it changes nothing", async () => {
    const s = setup();
    void s.engines.ensureLoaded(); // makes engine 0
    (s.made[0].transcribe as ReturnType<typeof vi.fn>).mockImplementation(() => new Promise<string>(() => undefined)); // a dead worker
    void s.engines.transcribe(new Float32Array(16)); // waits for the load
    s.engines.cancelTranscription(); // still loading: the load goes on
    expect(s.made[0].disposed).not.toHaveBeenCalled();
    s.made[0].finish();
    await new Promise((r) => setTimeout(r, 0)); // the transcription runs in the loaded model and never answers
    s.engines.cancelTranscription();
    expect(s.made[0].disposed).toHaveBeenCalledTimes(1);
    const next = s.engines.transcribe(new Float32Array(16));
    expect(s.made).toHaveLength(2);
    s.made[1].finish();
    await expect(next).resolves.toBe("text in en");
  });

  it("with a limit, a transcription without an answer ends its engine and rejects; the load time does not count", async () => {
    vi.useFakeTimers();
    try {
      const s = setup();
      const got = s.engines.transcribe(new Float32Array(16_000), 33_000).catch((e: Error) => e.message);
      await vi.advanceTimersByTimeAsync(60_000); // a long load: not counted
      (s.made[0].transcribe as ReturnType<typeof vi.fn>).mockImplementation(() => new Promise<string>(() => undefined));
      s.made[0].finish();
      await vi.advanceTimersByTimeAsync(32_999);
      expect(s.made[0].disposed).not.toHaveBeenCalled();
      await vi.advanceTimersByTimeAsync(1);
      expect(await got).toBe("the transcription took longer than 33 s");
      expect(s.made[0].disposed).toHaveBeenCalledTimes(1);
    } finally {
      vi.useRealTimers();
    }
  });
});
