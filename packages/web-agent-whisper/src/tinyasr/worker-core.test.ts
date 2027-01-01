import { describe, expect, it, vi } from "vitest";
import { sha256Hex } from "../cached-fetch.js";
import { FakeCacheStorage } from "../kokoro-fakes.test-helpers.js";
import { fakeTinyasr } from "./fakes.test-helpers.js";
import type { TinyasrExports, TinyasrRequest, TinyasrResponse } from "./tinyasr.types.js";
import { createTinyasrHandler, TINYASR_CACHE } from "./worker-core.js";

const ENGINE = new Uint8Array([0, 97, 115, 109]);
const PACKED = new Uint8Array([31, 139, 1, 2]);
const MODEL = new TextEncoder().encode("TZF7 model");

async function setup(o: { exports?: TinyasrExports; language?: string } = {}) {
  const f = fakeTinyasr({ words: [{ text: "Xin" }, { text: "chào" }] });
  const files: Record<string, Uint8Array> = {
    "https://s.test/w/runtimes/tinyasr/tinyasr.wasm": ENGINE,
    "https://s.test/w/models/tinyasr-vi/vi.tzf.gz": PACKED,
    "https://s.test/w/models/silero-vad/silero_vad_v5.onnx": new Uint8Array([9]),
  };
  const fetch = vi.fn((url: string) => Promise.resolve(files[url] ? new Response(files[url].slice()) : new Response("no", { status: 404 })));
  const posts: TinyasrResponse[] = [];
  const caches = new FakeCacheStorage();
  const deps = {
    fetch, caches, digest: sha256Hex, now: () => 0,
    post: (m: TinyasrResponse) => posts.push(m),
    allow: vi.fn(),
    gunzip: vi.fn(() => Promise.resolve(MODEL.slice())),
    instantiate: vi.fn(() => Promise.resolve(o.exports ?? f.x)),
    close: vi.fn(),
  };
  const load: Extract<TinyasrRequest, { type: "load" }> = {
    type: "load",
    engineUrl: "https://s.test/w/runtimes/tinyasr/tinyasr.wasm", engineSha256: await sha256Hex(ENGINE),
    modelUrl: "https://s.test/w/models/tinyasr-vi/vi.tzf.gz", modelSha256: await sha256Hex(PACKED),
    vadUrl: "https://s.test/w/models/silero-vad/silero_vad_v5.onnx", language: o.language ?? "vi", words: "pounds",
  };
  return { f, deps, posts, caches, fetch, load, handle: createTinyasrHandler(deps) };
}

describe("TinyASR worker", () => {
  it("loads the three files from our server, checks the language, and transcribes", async () => {
    const s = await setup();
    await s.handle(s.load);
    expect(s.deps.allow).toHaveBeenCalledTimes(3);
    expect(s.deps.gunzip).toHaveBeenCalledTimes(1);
    expect(s.posts.at(-1)).toEqual({ type: "ready" });
    expect(s.posts.some((p) => p.type === "progress")).toBe(true);
    await s.handle({ type: "transcribe", id: 1, audio: new Float32Array(16000) });
    expect(s.posts.at(-1)).toEqual({ type: "result", id: 1, text: "Xin chào" });
    expect(s.f.contexts).toEqual(["pounds@3"]);
    expect([...(await s.caches.open(TINYASR_CACHE.name)).entries.keys()]).toHaveLength(2); // engine and model, not Silero
  });
  it("a second load with the files cached makes 0 requests for them", async () => {
    const s = await setup();
    await s.handle(s.load);
    const again = createTinyasrHandler(s.deps);
    s.fetch.mockClear();
    await again(s.load);
    expect(s.fetch.mock.calls.map(([u]) => u)).toEqual(["https://s.test/w/models/silero-vad/silero_vad_v5.onnx"]);
  });
  it("a language the model does not have is a load error with the engine's reason; a later load tries again", async () => {
    const s = await setup({ language: "fr" });
    await s.handle(s.load);
    expect(s.posts.at(-1)).toMatchObject({ type: "error", kind: "load", message: expect.stringContaining("does not have the language") });
    await s.handle({ ...s.load, language: "vi" });
    expect(s.posts.at(-1)).toEqual({ type: "ready" });
  });
  it("an engine trap is fatal: the worker says so and closes", async () => {
    const f = fakeTinyasr({ words: [{ text: "x" }] });
    const exports = { ...f.x, tinyasr_file_push: () => { throw new WebAssembly.RuntimeError("unreachable"); } };
    const s = await setup({ exports });
    await s.handle(s.load);
    await s.handle({ type: "transcribe", id: 2, audio: new Float32Array(100) });
    expect(s.posts.at(-1)).toEqual({ type: "error", kind: "infer", id: 2, message: "unreachable", fatal: true });
    expect(s.deps.close).toHaveBeenCalledTimes(1);
  });
});
