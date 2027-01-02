// @vitest-environment node
import { createRequire } from "node:module";
import { describe, expect, it, vi } from "vitest";
import { createKokoroHandler, halfAt, KOKORO_VOICE_CACHE, KOKORO_VOICES_URL, makePiece, spaceLongDigits, VOICE_FILE_BYTES } from "./kokoro-worker-core.js";
import { TooLongError } from "./kokoro-model.js";
import { FakeCacheStorage } from "./kokoro-fakes.test-helpers.js";
import type { KokoroLibs, KokoroResponse, KokoroTtsLike } from "./kokoro.types.js";

/** A fake tts whose model takes at most `limit` characters (a stand-in for 512 ids). */
function tts(limit = 40): KokoroTtsLike & { calls: string[] } {
  const calls: string[] = [];
  return {
    calls,
    voices: { af_heart: {}, af_bella: {} },
    generate(text) {
      if (text.length >= limit) return Promise.reject(new TooLongError(text.length * 6));
      calls.push(text);
      return Promise.resolve({ audio: new Float32Array(text.length).fill(1), sampling_rate: 24000 });
    },
  };
}

describe("makePiece (long digits)", () => {
  it("W9 250 digits reach the model over several calls, in order, none twice, reporting working after each half", async () => {
    const digits = Array.from({ length: 250 }, (_, i) => String(i % 10)).join("");
    const t = tts(100); // spaced digits have spaces between them; each chunk is short enough for 320 ids
    const working = vi.fn();
    const out = await makePiece(t, digits, "af_heart", 1, 0, working);
    expect(t.calls.length).toBeGreaterThan(1);
    expect(t.calls.every((c) => c.length < 100)).toBe(true);
    expect(t.calls.map((c) => c.replace(/ /g, "")).join("")).toBe(digits);
    expect(out.audio.length).toBe(t.calls.reduce((n, c) => n + c.length, 0));
    expect(working).toHaveBeenCalled();
  });
  it("W10 a normal sentence runs once", async () => {
    const t = tts();
    await makePiece(t, "Three are open.", "af_heart", 1);
    expect(t.calls).toEqual(["Three are open."]);
  });
  it("W11 the cut is at the last space at or before the middle", () => {
    expect(halfAt("aaa bbb ccc dddd")).toBe(7);
    expect(halfAt("aaaaaaaaaa bb")).toBe(10); // no space before the middle: the first after it
  });
  it("W12 a surrogate pair at the middle is not cut", () => {
    const s = `${"x".repeat(9)}😀${"y".repeat(9)}`; // the pair at 9-10, the middle is 10
    expect(halfAt(s)).toBe(9);
  });
  it("W13 the depth limit ends in an error", async () => {
    const t = tts(1); // nothing is ever short enough
    await expect(makePiece(t, "a".repeat(200), "af_heart", 1)).rejects.toThrow("too long for the model");
    expect(t.calls).toEqual([]);
  });
});

describe("spaceLongDigits (phonemizer drops past digit 44)", () => {
  it("D1 leaves 30 digits and text without digits unchanged", () => {
    const d30 = "1234567890".repeat(3);
    expect(spaceLongDigits(d30)).toBe(d30);
    expect(spaceLongDigits("Order 12345 ships today.")).toBe("Order 12345 ships today.");
  });
  it("D2 spaces 31 digits, digits inside a sentence, and two runs in one text", () => {
    const d31 = `${"1234567890".repeat(3)}1`;
    expect(spaceLongDigits(d31)).toBe(d31.split("").join(" "));
    expect(spaceLongDigits(`Code ${d31} and ${d31}!`)).toBe(`Code ${d31.split("").join(" ")} and ${d31.split("").join(" ")}!`);
  });
  it("D3 real phonemizer keeps all 100 digits after spaceLongDigits and drops them without it", async () => {
    const req = createRequire(import.meta.url);
    const kokoroPath = req.resolve("kokoro-js");
    const ph = req(req.resolve("phonemizer", { paths: [kokoroPath] })) as {
      phonemize(text: string, language?: string): Promise<string[]>;
    };
    const d100 = "1234567890".repeat(10);
    const countOnes = (s: string) => (s.match(/wˈʌn/g) ?? []).length; // "1" appears 10 times in 100 digits
    const raw = (await ph.phonemize(d100, "en-us")).join(" ");
    const spaced = (await ph.phonemize(spaceLongDigits(d100), "en-us")).join(" ");
    expect(countOnes(raw)).toBeLessThan(10); // phonemizer silently drops digits past 44
    expect(countOnes(spaced)).toBe(10);
  });
});

function harness(over: { voiceStatus?: number; voiceBytes?: number; manifest?: unknown } = {}) {
  const posts: KokoroResponse[] = [];
  const rewrites: Array<[string, string]> = [];
  const allowed: string[] = [];
  const caches = new FakeCacheStorage();
  const manifest = over.manifest ?? { version: 1, models: {}, kokoro: { dir: "kokoro-v1.0", file: "kokoro-v1.0.onnx", sha256: "a".repeat(64), voices: ["af_heart"] } };
  const fetch = vi.fn((url: string) => {
    if (url.endsWith("models.json")) return Promise.resolve(new Response(JSON.stringify(manifest)));
    if (url.endsWith(".bin")) return Promise.resolve(new Response(new Uint8Array(over.voiceBytes ?? VOICE_FILE_BYTES), { status: over.voiceStatus ?? 200 }));
    return Promise.resolve(new Response(new Uint8Array(8)));
  });
  const t = tts();
  const libs = {
    transformers: { env: { allowRemoteModels: true, allowLocalModels: false, localModelPath: "", backends: { onnx: { wasm: {} } } }, AutoTokenizer: { from_pretrained: vi.fn(() => Promise.resolve({})) } },
    ort: { env: { wasm: {} }, Tensor: class { constructor(public type: string, public data: unknown, public dims: readonly number[]) {} }, InferenceSession: { create: vi.fn(() => Promise.resolve({ inputNames: ["tokens", "style", "speed"], outputNames: ["audio"], run: vi.fn(), release: vi.fn() })) } },
    KokoroTTS: vi.fn(function () { return t; }), // a function, not an arrow: it is called with new
  } as unknown as KokoroLibs;
  const handle = createKokoroHandler({
    fetch, caches, digest: null, now: () => 0,
    sleep: (ms) => new Promise((r) => setTimeout(r, ms)),
    stalled: () => false,
    setVisible: () => undefined,
    loadLibs: () => Promise.resolve(libs),
    post: (m) => posts.push(m), allow: (a) => allowed.push(a), rewrite: (f, to) => rewrites.push([f, to]),
  });
  return { handle, posts, rewrites, allowed, caches, fetch, t };
}

describe("createKokoroHandler", () => {
  const load = { type: "load", modelUrl: "https://s.test/m/", wasmUrl: "https://s.test/ort/" } as const;

  it("W1 load allows both folders, rewrites the voice address, deletes kokoro-voices and posts ready", async () => {
    const h = harness();
    await h.handle(load);
    expect(h.allowed).toEqual(["https://s.test/m/", "https://s.test/ort/"]);
    expect(h.rewrites).toEqual([[KOKORO_VOICES_URL, "https://s.test/m/kokoro-v1.0/voices/"]]);
    expect(h.caches.deleted).toContain(KOKORO_VOICE_CACHE);
    expect(h.posts.at(-1)).toEqual({ type: "ready", voices: ["af_heart"] });
  });
  it("W2 the model file is asked with no-store and the voice check with no-cache", async () => {
    const h = harness();
    await h.handle(load);
    expect(h.fetch).toHaveBeenCalledWith("https://s.test/m/kokoro-v1.0/kokoro-v1.0.onnx", { cache: "no-store" });
    expect(h.fetch).toHaveBeenCalledWith("https://s.test/m/kokoro-v1.0/voices/af_heart.bin", { cache: "no-cache" });
  });
  it("W3 no kokoro field is a load error", async () => {
    const h = harness({ manifest: { version: 1, models: {} } });
    await h.handle(load);
    expect(h.posts.at(-1)).toMatchObject({ type: "error", kind: "load" });
  });
  it("W4 a missing voice file is a load error", async () => {
    const h = harness({ voiceStatus: 404 });
    await h.handle(load);
    expect(h.posts.at(-1)).toMatchObject({ type: "error", kind: "load", message: "voice af_heart.bin: HTTP 404" });
  });
  it("W5 a voice file of the wrong size is a load error", async () => {
    const h = harness({ voiceBytes: 100 });
    await h.handle(load);
    expect(h.posts.at(-1)).toMatchObject({ type: "error", kind: "load" });
  });
  it("W6 speak posts audio with its id; pieces run one at a time, in order", async () => {
    const h = harness();
    await h.handle(load);
    await Promise.all([
      h.handle({ type: "speak", id: 1, text: "One.", voice: "af_heart", speed: 1 }),
      h.handle({ type: "speak", id: 2, text: "Two.", voice: "af_heart", speed: 1 }),
    ]);
    expect(h.posts.filter((p) => p.type === "audio").map((p) => (p as { id: number }).id)).toEqual([1, 2]);
    expect(h.t.calls).toEqual(["One.", "Two."]);
  });
  it("W7 a failed piece posts a speak error with its id and the next piece still runs", async () => {
    const h = harness();
    await h.handle(load);
    h.t.generate = vi.fn().mockRejectedValueOnce(new Error("bad")).mockResolvedValue({ audio: new Float32Array(1), sampling_rate: 24000 });
    await h.handle({ type: "speak", id: 1, text: "x", voice: "af_heart", speed: 1 });
    await h.handle({ type: "speak", id: 2, text: "y", voice: "af_heart", speed: 1 });
    expect(h.posts.slice(-2)).toMatchObject([{ type: "error", kind: "speak", id: 1, message: "bad" }, { type: "audio", id: 2 }]);
  });
  it("W8 a second load message loads nothing again", async () => {
    const h = harness();
    await h.handle(load);
    const n = h.fetch.mock.calls.length;
    await h.handle(load);
    expect(h.fetch.mock.calls.length).toBe(n);
  });
});
