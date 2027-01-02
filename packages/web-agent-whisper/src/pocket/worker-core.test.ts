import { describe, expect, it } from "vitest";
import { fakeOrt, fakeViGlobals, fakeZhGlobals } from "./pocket-fakes.test-helpers.js";
import { createPocketHandler, POCKET_RATE } from "./worker-core.js";
import type { PocketGlobals, PocketRequest, PocketResponse, PocketWorkerDeps } from "./pocket.types.js";

const VI_FILES = {
  model: { path: "custom-vi.onnx", sha256: "a".repeat(64) },
  g2p: { path: "custom-g2p.js", sha256: "b".repeat(64) },
  lexicon: { path: "custom-lex.js", sha256: "c".repeat(64) },
};

const ZH_FILES = {
  model: { path: "model_fp16.onnx", sha256: "d".repeat(64) },
  g2p: { path: "g2p.js", sha256: "e".repeat(64) },
  normalize: { path: "normalize.js", sha256: "f".repeat(64) },
};

const VI_LOAD: PocketRequest = {
  type: "load",
  modelUrl: "https://s.test/m/",
  wasmUrl: "https://s.test/ort/",
  dir: "pocket-vi",
  language: "vi",
  files: VI_FILES,
  speaker: "female",
};

const ZH_LOAD: PocketRequest = {
  type: "load",
  modelUrl: "https://s.test/m/",
  wasmUrl: "https://s.test/ort/",
  dir: "pocket-zh",
  language: "zh",
  files: ZH_FILES,
  speaker: "female-2",
};

function harness(over: {
  globals?: PocketGlobals;
  ort?: Parameters<typeof fakeOrt>[0];
  hashes?: Record<string, string>;
  digest?: PocketWorkerDeps["digest"];
  caches?: PocketWorkerDeps["caches"];
} = {}) {
  const posted: PocketResponse[] = [];
  const allowed: string[] = [];
  const requested: string[] = [];
  const imported: string[] = [];
  const ortFake = fakeOrt(over.ort);
  const deps: PocketWorkerDeps = {
    fetch: (url) => {
      requested.push(url);
      const baseUrl = url.split("?")[0] ?? url;
      return Promise.resolve(new Response(new TextEncoder().encode(baseUrl)));
    },
    caches: over.caches ?? null,
    digest: over.digest ?? ((bytes) => {
      const baseUrl = new TextDecoder().decode(bytes);
      return Promise.resolve(over.hashes?.[baseUrl] ?? "bad");
    }),
    now: () => 0,
    sleep: (ms) => new Promise((r) => setTimeout(r, ms)),
    stalled: () => false,
    setVisible: () => undefined,
    post: (m) => posted.push(m),
    allow: (a) => allowed.push(a),
    loadOrt: () => Promise.resolve(ortFake.ort),
    importScript: (url) => {
      imported.push(url);
      return Promise.resolve();
    },
    getGlobals: () => over.globals ?? {},
  };
  const handle = createPocketHandler(deps);
  return { handle, posted, allowed, requested, imported, ortFake };
}

const VI_HASHES: Record<string, string> = {
  "https://s.test/m/pocket-vi/custom-vi.onnx": VI_FILES.model.sha256,
  "https://s.test/m/pocket-vi/custom-g2p.js": VI_FILES.g2p.sha256,
  "https://s.test/m/pocket-vi/custom-lex.js": VI_FILES.lexicon.sha256,
};

const ZH_HASHES: Record<string, string> = {
  "https://s.test/m/pocket-zh/model_fp16.onnx": ZH_FILES.model.sha256,
  "https://s.test/m/pocket-zh/g2p.js": ZH_FILES.g2p.sha256,
  "https://s.test/m/pocket-zh/normalize.js": ZH_FILES.normalize.sha256,
};

describe("createPocketHandler", () => {
  it("loads vi files by models.json path, verifies sha256 before import(), sets lexicon and posts ready", async () => {
    const vi = fakeViGlobals();
    const h = harness({ globals: vi.globals, hashes: VI_HASHES });
    await h.handle({ ...VI_LOAD });
    expect(h.posted.filter((m) => m.type === "ready")).toEqual([{ type: "ready", speaker: "female" }]);
    expect(h.allowed).toEqual(["https://s.test/m/", "https://s.test/ort/"]);
    expect(h.requested.sort()).toEqual([
      "https://s.test/m/pocket-vi/custom-g2p.js?v=" + VI_FILES.g2p.sha256,
      "https://s.test/m/pocket-vi/custom-lex.js?v=" + VI_FILES.lexicon.sha256,
      "https://s.test/m/pocket-vi/custom-vi.onnx",
    ].sort());
    expect(h.imported).toEqual([
      "https://s.test/m/pocket-vi/custom-lex.js?v=" + VI_FILES.lexicon.sha256,
      "https://s.test/m/pocket-vi/custom-g2p.js?v=" + VI_FILES.g2p.sha256,
    ]);
    expect(vi.lexicons).toEqual(["cat=cát"]);
  });

  it("loads vi without optional lexicon file and does not call setEnglishLexicon", async () => {
    const vi = fakeViGlobals();
    const h = harness({ globals: vi.globals, hashes: VI_HASHES });
    await h.handle({ ...VI_LOAD, files: { model: VI_FILES.model, g2p: VI_FILES.g2p } });
    expect(h.posted.filter((m) => m.type === "ready")).toEqual([{ type: "ready", speaker: "female" }]);
    expect(h.imported).toEqual(["https://s.test/m/pocket-vi/custom-g2p.js?v=" + VI_FILES.g2p.sha256]);
    expect(vi.lexicons).toEqual([]);
  });

  it("refuses a changed text-rule file even when Cache Storage holds a valid copy, and never calls importScript", async () => {
    const vi = fakeViGlobals();
    const validKey = `https://s.test/m/pocket-vi/custom-g2p.js?v=${VI_FILES.g2p.sha256}`;
    const validBytes = new TextEncoder().encode("https://s.test/m/pocket-vi/custom-g2p.js");
    const fakeCache = {
      match: (key: string) => Promise.resolve(key === validKey ? new Response(validBytes) : undefined),
      put: () => Promise.resolve(),
      keys: () => Promise.resolve([]),
      delete: () => Promise.resolve(false),
    };
    const fakeCaches = {
      open: () => Promise.resolve(fakeCache),
      delete: () => Promise.resolve(false),
    };
    const h = harness({
      globals: vi.globals,
      caches: fakeCaches,
      hashes: { ...VI_HASHES, "https://s.test/m/pocket-vi/custom-g2p.js": "0".repeat(64) },
    });
    await h.handle({ ...VI_LOAD });
    const err = h.posted.find((m) => m.type === "error");
    expect(err).toMatchObject({ type: "error", kind: "load" });
    expect((err as { message: string }).message).toContain("damaged");
    expect(h.imported).toEqual([]);
  });

  it("speaks Vietnamese with date rewrite, sentence gap after punctuation, male voice_id and the male gain", async () => {
    const vi = fakeViGlobals({ chunks: () => ["Câu một.", "Câu hai."] });
    const h = harness({ globals: vi.globals, hashes: VI_HASHES, ort: { samples: new Float32Array([0.5, 0.5]) } });
    await h.handle({ ...VI_LOAD, speaker: "male" });
    await h.handle({ type: "speak", id: 3, text: "Hàng giao ngày 15/1 lúc 10h30.", speed: 1 });
    expect(vi.normalized).toEqual(["Hàng giao ngày 15 tháng 1 lúc 10h30."]);
    const audio = h.posted.find((m) => m.type === "audio") as Extract<PocketResponse, { type: "audio" }>;
    expect(audio.id).toBe(3);
    expect(audio.sampleRate).toBe(POCKET_RATE);
    // 2 samples + 0.25 s gap (6000 samples) + 2 samples
    expect(audio.samples.length).toBe(6004);
    expect((h.ortFake.fed[0].voice_id.data as BigInt64Array)[0]).toBe(0n);
    // male factor 1.9 on the 0.5 samples
    expect(audio.samples[0]).toBeCloseTo(0.95);
    expect(audio.samples[6003]).toBeCloseTo(0.95);
  });

  it("applies the female factor and keeps a loud piece below 0.98", async () => {
    const vi = fakeViGlobals();
    const h = harness({ globals: vi.globals, hashes: VI_HASHES, ort: { samples: new Float32Array([0.4, -0.4]) } });
    await h.handle({ ...VI_LOAD });
    await h.handle({ type: "speak", id: 4, text: "Xin chào.", speed: 1 });
    const audio = h.posted.find((m) => m.type === "audio") as Extract<PocketResponse, { type: "audio" }>;
    expect(audio.samples[0]).toBeCloseTo(0.56);

    const loud = harness({ globals: vi.globals, hashes: VI_HASHES, ort: { samples: new Float32Array([0.9, -0.9]) } });
    await loud.handle({ ...VI_LOAD, speaker: "male" });
    await loud.handle({ type: "speak", id: 5, text: "Xin chào.", speed: 1 });
    const loudAudio = loud.posted.find((m) => m.type === "audio") as Extract<PocketResponse, { type: "audio" }>;
    expect(Math.max(...Array.from(loudAudio.samples, Math.abs))).toBeCloseTo(0.98);
  });

  it("loads and speaks Chinese with neutral [1, 0, 0] stress rows and male-1 voice_id", async () => {
    const zh = fakeZhGlobals({ phonemeIds: [1, 12, 2] });
    const h = harness({ globals: zh.globals, hashes: ZH_HASHES });
    await h.handle({ ...ZH_LOAD, speaker: "male-1" });
    expect(h.posted.filter((m) => m.type === "ready")).toEqual([{ type: "ready", speaker: "male-1" }]);
    expect(h.imported).toEqual([
      "https://s.test/m/pocket-zh/normalize.js?v=" + ZH_FILES.normalize.sha256,
      "https://s.test/m/pocket-zh/g2p.js?v=" + ZH_FILES.g2p.sha256,
    ]);
    await h.handle({ type: "speak", id: 5, text: "你好", speed: 1 });
    const feed = h.ortFake.fed[0];
    expect((feed.voice_id.data as BigInt64Array)[0]).toBe(0n);
    expect(Array.from(feed.stress.data as Float32Array)).toEqual([1, 0, 0, 1, 0, 0, 1, 0, 0]);
  });

  it("skips empty Chinese utterances without running ONNX or throwing", async () => {
    const zh = fakeZhGlobals({ phonemeIds: [1, 2] });
    const h = harness({ globals: zh.globals, hashes: ZH_HASHES });
    await h.handle({ ...ZH_LOAD });
    await h.handle({ type: "speak", id: 9, text: "...", speed: 1 });
    const audio = h.posted.find((m) => m.type === "audio") as Extract<PocketResponse, { type: "audio" }>;
    expect(audio.samples.length).toBe(0);
    expect(h.ortFake.fed).toHaveLength(0);
  });

  it("reports load errors for unknown speaker, missing files, bad ONNX shape and missing globals", async () => {
    const badSpeaker = harness({ globals: fakeViGlobals().globals, hashes: VI_HASHES });
    await badSpeaker.handle({ ...VI_LOAD, speaker: "ghost" });
    expect((badSpeaker.posted.find((m) => m.type === "error") as { message: string }).message).toContain("female, male");

    const badShape = harness({ globals: fakeViGlobals().globals, hashes: VI_HASHES, ort: { inputNames: ["bad"] } });
    await badShape.handle({ ...VI_LOAD });
    expect((badShape.posted.find((m) => m.type === "error") as { message: string }).message).toContain("unknown inputs or outputs");
    expect(badShape.ortFake.isReleased()).toBe(true);

    const noGlobal = harness({ globals: {}, hashes: VI_HASHES });
    await noGlobal.handle({ ...VI_LOAD });
    expect((noGlobal.posted.find((m) => m.type === "error") as { message: string }).message).toContain("TinyVocaG2P");
    expect(noGlobal.ortFake.isReleased()).toBe(true);
  });

  it("a speak error carries its id; speak before load fails", async () => {
    const h = harness({ globals: fakeZhGlobals().globals, hashes: ZH_HASHES, ort: { failRun: "boom" } });
    await h.handle({ type: "speak", id: 1, text: "你好", speed: 1 });
    expect(h.posted.find((m) => m.type === "error" && m.id === 1)).toMatchObject({ kind: "speak", message: "not loaded" });
    await h.handle({ ...ZH_LOAD });
    await h.handle({ type: "speak", id: 2, text: "你好", speed: 1 });
    expect(h.posted.find((m) => m.type === "error" && m.id === 2)).toMatchObject({ message: "boom" });
  });
});
