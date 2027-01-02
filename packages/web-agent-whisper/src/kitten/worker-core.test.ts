import { describe, expect, it } from "vitest";
import { makeNpy, makeZip, fakeLibs, voicesNpz } from "./kitten-fakes.test-helpers.js";
import { createKittenHandler } from "./worker-core.js";
import type { KittenRequest, KittenResponse, KittenWorkerDeps } from "./kitten.types.js";

const MODEL = { path: "kitten_tts_2_nano_en.onnx", sha256: "a".repeat(64) };
const VOICES = { path: "voices_en.npz", sha256: "b".repeat(64) };
const LOAD: KittenRequest = {
  type: "load", modelUrl: "https://s.test/m/", wasmUrl: "https://s.test/ort/", dir: "kitten-nano-en",
  files: { model: MODEL, voices: VOICES }, speaker: "serena",
};

function harness(over: Parameters<typeof fakeLibs>[0] = {}, zip?: Uint8Array) {
  const posted: KittenResponse[] = [];
  const allowed: string[] = [];
  const requested: string[] = [];
  const libs = fakeLibs(over);
  const deps: KittenWorkerDeps = {
    fetch: (url) => {
      requested.push(url);
      const ok = url.endsWith(MODEL.path) || url.endsWith(VOICES.path);
      if (!ok) return Promise.resolve(new Response("no", { status: 404 }));
      const body = url.endsWith(MODEL.path) ? new Uint8Array([1, 2, 3]) : zip ?? new Uint8Array();
      return Promise.resolve(new Response(body));
    },
    caches: null,
    digest: null,
    now: () => 0,
    sleep: (ms) => new Promise((r) => setTimeout(r, ms)),
    stalled: () => false,
    setVisible: () => undefined,
    post: (m) => posted.push(m),
    allow: (a) => allowed.push(a),
    loadLibs: () => Promise.resolve(libs),
  };
  const handle = createKittenHandler(deps);
  return { handle, posted, allowed, requested, libs };
}

describe("createKittenHandler", () => {
  it("loads the model, the voices and the tokenizer from our own server, and posts ready", async () => {
    const h = harness({}, await voicesNpz());
    await h.handle({ ...LOAD });
    expect(h.posted.filter((m) => m.type === "ready")).toEqual([{ type: "ready", speaker: "serena" }]);
    expect(h.posted.some((m) => m.type === "progress")).toBe(true);
    expect(h.allowed).toEqual(["https://s.test/m/", "https://s.test/ort/"]);
    expect(h.requested.sort()).toEqual([
      "https://s.test/m/kitten-nano-en/kitten_tts_2_nano_en.onnx",
      "https://s.test/m/kitten-nano-en/voices_en.npz",
    ]);
  });

  it("speaks with the converted symbols, the Kokoro voice name for the phonemizer, and the chosen speaker row", async () => {
    const zip = await makeZip({ "danny.npy": makeNpy(510, 256, (i) => i) });
    const h = harness({ tokenize: () => [1, 2, 3, 4, 5] }, zip);
    await h.handle({ ...LOAD, speaker: "danny" });
    await h.handle({ type: "speak", id: 7, text: "hello", speed: 1.2 });
    const audio = h.posted.find((m) => m.type === "audio");
    expect(audio).toMatchObject({ type: "audio", id: 7, sampleRate: 24000 });
    expect(h.libs.generated).toEqual([{ voice: "af_heart", speed: 1.2 }]);
    expect(h.libs.tokened).toEqual(["hellɔ"]); // kittenSymbols("hello"): "o" becomes "ɔ"
    const feed = h.libs.fed[0];
    // style row: min(max(5 - 2, 0), 509) = 3, from danny's array
    expect((feed.style.data as Float32Array)[0]).toBe(3 * 256);
    expect(feed.input_ids.data).toBeInstanceOf(BigInt64Array);
    expect((feed.speed.data as Float32Array)[0]).toBeCloseTo(1.2);
  });

  it("a voice that voices_en.npz does not have is a load error that lists the voices", async () => {
    const h = harness({}, await voicesNpz());
    await h.handle({ ...LOAD, speaker: "nobody" });
    const err = h.posted.find((m) => m.type === "error");
    expect(err).toMatchObject({ type: "error", kind: "load" });
    expect((err as { message: string }).message).toContain('no voice "nobody"');
    expect((err as { message: string }).message).toContain("serena, danny");
  });

  it("missing model files, a wrong model shape and a damaged voice file are load errors", async () => {
    const noModel = harness({}, await voicesNpz());
    await noModel.handle({ ...LOAD, files: { voices: VOICES } });
    expect(noModel.posted.find((m) => m.type === "error")).toMatchObject({ kind: "load" });

    const badShape = harness({ inputNames: ["tokens", "style", "speed"] }, await voicesNpz());
    await badShape.handle({ ...LOAD });
    expect((badShape.posted.find((m) => m.type === "error") as { message: string }).message).toContain(
      "unknown inputs or outputs",
    );

    const damaged = harness({}, new Uint8Array(10));
    await damaged.handle({ ...LOAD });
    expect((damaged.posted.find((m) => m.type === "error") as { message: string }).message).toContain("not a zip file");
  });

  it("applies the fixed speaker gain and keeps a loud piece below 0.98", async () => {
    const h = harness({ sampleValue: 0.5 }, await voicesNpz());
    await h.handle({ ...LOAD });
    await h.handle({ type: "speak", id: 1, text: "hi", speed: 1 });
    const audio = h.posted.find((m) => m.type === "audio") as { samples: Float32Array };
    expect(audio.samples[0]).toBeCloseTo(0.235); // serena factor 0.47 on 0.5

    const d = harness({ sampleValue: 0.4 }, await voicesNpz());
    await d.handle({ ...LOAD, speaker: "danny" });
    await d.handle({ type: "speak", id: 2, text: "hi", speed: 1 });
    const dannyAudio = d.posted.find((m) => m.type === "audio") as { samples: Float32Array };
    expect(dannyAudio.samples[0]).toBeCloseTo(0.412); // danny factor 1.03 on 0.4

    const loud = harness({ sampleValue: 1 }, await voicesNpz());
    await loud.handle({ ...LOAD, speaker: "danny" });
    await loud.handle({ type: "speak", id: 3, text: "hi", speed: 1 });
    const loudAudio = loud.posted.find((m) => m.type === "audio") as { samples: Float32Array };
    expect(Math.max(...Array.from(loudAudio.samples, Math.abs))).toBeCloseTo(0.98);
  });

  it("a speak error carries its id and says nothing else; speak before load fails", async () => {
    const h = harness({ failRun: "boom" }, await voicesNpz());
    await h.handle({ type: "speak", id: 1, text: "hi", speed: 1 });
    expect(h.posted.find((m) => m.type === "error" && m.id === 1)).toMatchObject({ kind: "speak", message: "not loaded" });
    await h.handle({ ...LOAD });
    await h.handle({ type: "speak", id: 2, text: "hi", speed: 1 });
    expect(h.posted.find((m) => m.type === "error" && m.id === 2)).toMatchObject({ message: "boom" });
  });
});
