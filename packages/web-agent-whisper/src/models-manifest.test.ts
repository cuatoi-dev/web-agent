import { describe, expect, it, vi } from "vitest";
import { LOAD_STALL_MS } from "./load-watchdog.js";
import type { LoadClock } from "./load-watchdog.types.js";
import { parseModelsManifest, parsePageManifest, readManifestJson, readPageManifest, whisperSpecOf } from "./models-manifest.js";

const SHA = "a".repeat(64);
const VAD = { file: "silero-vad/silero_vad_v5.onnx" };
const WHISPER = { dir: "whisper-base.en", dtype: "q8", multilingual: false };
const TINY_VI = { id: "tinyasr-vi", runtime: "tinyasr", dir: "tinyasr-vi", languages: ["vi"], files: { model: { path: "vi.tzf.gz", sha256: SHA } } };
const BASE_EN = { id: "whisper-base.en", runtime: "transformers", dir: "whisper-base.en", languages: ["en"], files: {}, options: { dtype: "q8", multilingual: false } };

describe("parseModelsManifest (the workers)", () => {
  it("accepts a models.json without whisper: the speech detector still finds Silero", () => {
    expect(parseModelsManifest({ version: 1, vad: VAD, stt: [TINY_VI] })).toEqual({ version: 1, vad: VAD });
  });
  it("rejects a whisper field that is there but not valid", () => {
    expect(parseModelsManifest({ version: 1, vad: VAD, whisper: { ...WHISPER, dtype: "bad" } })).toBeNull();
  });
});

describe("parsePageManifest (the page)", () => {
  it("uses the stt list when there is one, and ignores whisper then", () => {
    const m = parsePageManifest({ version: 1, vad: VAD, whisper: WHISPER, stt: [TINY_VI] });
    expect(m?.stt.map((e) => e.id)).toEqual(["tinyasr-vi"]);
  });
  it("turns whisper into one model for any language when there is no list", () => {
    const m = parsePageManifest({ version: 1, vad: VAD, whisper: WHISPER });
    expect(m?.stt).toEqual([{ id: "whisper-base.en", runtime: "transformers", dir: "whisper-base.en", languages: [], files: {},
      options: { dtype: "q8", multilingual: false } }]);
  });
  it("drops an entry that is not valid and keeps the rest", () => {
    const bad = [{ ...TINY_VI, dir: "../x" }, { ...TINY_VI, files: { model: { path: "vi.tzf.gz", sha256: "short" } } },
      { ...BASE_EN, options: { dtype: "nope", multilingual: false } }, { ...TINY_VI, languages: ["Vietnamese"] }];
    expect(parsePageManifest({ version: 1, vad: VAD, stt: [...bad, BASE_EN] })?.stt.map((e) => e.id)).toEqual(["whisper-base.en"]);
  });
  it("reads the tts list: the voice models, and [] when the file has none", () => {
    const entry = { id: "kitten-nano-en", runtime: "kitten", dir: "kitten-nano-en", languages: ["en"],
      files: { model: { path: "k.npz", sha256: SHA } } };
    const m = parsePageManifest({ version: 1, vad: VAD, stt: [], tts: [entry, { id: "bad" }] });
    expect(m?.tts.map((e) => e.id)).toEqual(["kitten-nano-en"]);
    expect(parsePageManifest({ version: 1, vad: VAD })?.tts).toEqual([]);
    expect(parsePageManifest({ version: 1, vad: VAD, tts: "x" })?.tts).toEqual([]);
  });
  it("an older models.json with a kokoro field and no tts list gives one Kokoro voice model", () => {
    const m = parsePageManifest({
      version: 1, vad: VAD,
      kokoro: { dir: "kokoro-v1.0", file: "kokoro-v1.0.onnx", sha256: SHA, voices: ["af_heart"] },
    });
    expect(m?.tts).toEqual([{
      id: "kokoro-v1.0", runtime: "kokoro", dir: "kokoro-v1.0", languages: ["en"],
      files: { model: { path: "kokoro-v1.0.onnx", sha256: SHA } },
      options: { voices: ["af_heart"] },
    }]);
    // a kokoro field that is not valid gives no voice model, not an invalid file
    expect(parsePageManifest({ version: 1, vad: VAD, kokoro: { dir: "../x" } })?.tts).toEqual([]);
  });
  it("with a tts list the kokoro field does not count", () => {
    const k = { id: "kokoro-82m-v1.0", runtime: "kokoro", dir: "kokoro-82m-v1.0", languages: ["en"], files: {} };
    const older = { dir: "kokoro-v1.0", file: "kokoro-v1.0.onnx", sha256: SHA, voices: ["af_heart"] };
    expect(parsePageManifest({ version: 1, vad: VAD, tts: [k], kokoro: older })?.tts.map((e) => e.id))
      .toEqual(["kokoro-82m-v1.0"]);
    expect(parsePageManifest({ version: 1, vad: VAD, tts: [], kokoro: older })?.tts).toEqual([]);
  });
  it("reads the engine file and hash of each runtime", () => {
    const m = parsePageManifest({ version: 1, vad: VAD, stt: [], runtimes: { tinyasr: { engine: "runtimes/tinyasr/tinyasr.wasm", sha256: SHA } } });
    expect(m?.runtimes).toEqual({ tinyasr: { engine: "runtimes/tinyasr/tinyasr.wasm", sha256: SHA } });
    expect(m?.vadFile).toBe(VAD.file);
  });
  it("gives the worker the Whisper model of a transformers entry only", () => {
    const [base, vi] = parsePageManifest({ version: 1, vad: VAD, stt: [BASE_EN, TINY_VI] })!.stt;
    expect(whisperSpecOf(base)).toEqual({ dir: "whisper-base.en", dtype: "q8", multilingual: false });
    expect(whisperSpecOf(vi)).toBeUndefined();
  });
});

describe("readPageManifest", () => {
  it("fetches models.json once per folder and gives null when it is missing", async () => {
    const fetchFn = vi.fn(() => Promise.resolve(new Response("no", { status: 404 })));
    const url = "https://s.test/once/models/";
    expect(await readPageManifest(url, fetchFn)).toBeNull();
    expect(await readPageManifest(url, fetchFn)).toBeNull();
    expect(fetchFn).toHaveBeenCalledTimes(1);
    expect(fetchFn).toHaveBeenCalledWith(`${url}models.json`, expect.objectContaining({ cache: "no-store" }));
  });

  it("no answer twice rejects, and the next call fetches again", async () => {
    const timers: Array<{ fn: () => void; ms: number; live: boolean }> = [];
    const clock: LoadClock = {
      setTimeout: (fn, ms) => { const t = { fn, ms, live: true }; timers.push(t); return t; },
      clearTimeout: (id) => { (id as { live: boolean }).live = false; },
      visible: () => true,
      onVisibility: () => () => undefined,
    };
    let calls = 0;
    const fetchFn = vi.fn((_url: string, init?: RequestInit) => {
      calls += 1;
      if (calls <= 2) {
        return new Promise<Response>((_res, rej) => {
          init?.signal?.addEventListener("abort", () => rej(new Error("aborted")));
        });
      }
      return Promise.resolve(new Response(JSON.stringify({ version: 1, vad: VAD }), { status: 200 }));
    });
    const url = "https://s.test/twice-hang/models/";
    const first = readManifestJson(url, fetchFn, clock);
    expect(timers.find((t) => t.live)?.ms).toBe(LOAD_STALL_MS);
    timers.find((t) => t.live)?.fn();
    await Promise.resolve();
    timers.find((t) => t.live)?.fn();
    await expect(first).rejects.toThrow();
    expect(calls).toBe(2);
    expect(await readManifestJson(url, fetchFn, clock)).toEqual({ version: 1, vad: VAD });
    expect(calls).toBe(3);
  });

  it("no answer once returns the value of the second try", async () => {
    const timers: Array<{ fn: () => void; ms: number; live: boolean }> = [];
    const clock: LoadClock = {
      setTimeout: (fn, ms) => { const t = { fn, ms, live: true }; timers.push(t); return t; },
      clearTimeout: (id) => { (id as { live: boolean }).live = false; },
      visible: () => true,
      onVisibility: () => () => undefined,
    };
    let calls = 0;
    const fetchFn = vi.fn((_url: string, init?: RequestInit) => {
      calls += 1;
      if (calls === 1) {
        return new Promise<Response>((_res, rej) => {
          init?.signal?.addEventListener("abort", () => rej(new Error("aborted")));
        });
      }
      return Promise.resolve(new Response(JSON.stringify({ version: 1, vad: VAD }), { status: 200 }));
    });
    const url = "https://s.test/once-hang/models/";
    const p = readManifestJson(url, fetchFn, clock);
    timers.find((t) => t.live)?.fn();
    expect(await p).toEqual({ version: 1, vad: VAD });
    expect(calls).toBe(2);
  });
});
