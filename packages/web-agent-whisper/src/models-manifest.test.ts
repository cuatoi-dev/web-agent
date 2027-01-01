import { describe, expect, it, vi } from "vitest";
import { parseModelsManifest, parsePageManifest, readPageManifest, whisperSpecOf } from "./models-manifest.js";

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
    expect(fetchFn).toHaveBeenCalledWith(`${url}models.json`, { cache: "no-store" });
  });
});
