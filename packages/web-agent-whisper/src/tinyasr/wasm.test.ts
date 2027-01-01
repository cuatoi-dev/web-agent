import { describe, expect, it } from "vitest";
import { fakeTinyasr } from "./fakes.test-helpers.js";
import { loadTinyasr, transcribeTinyasr } from "./wasm.js";

const MODEL = new TextEncoder().encode("TZF7 model");

describe("TinyASR calls", () => {
  it("loads, pushes 1 s at a time, joins the words and frees every buffer", () => {
    const f = fakeTinyasr({ words: [{ text: "Xin" }, { text: "chào" }, { text: "你" }, { text: "好", join: true }] });
    const models = loadTinyasr(f.x, MODEL, new Uint8Array(10));
    expect(f.live.size).toBe(0);
    expect(transcribeTinyasr(f.x, models, "vi", new Float32Array(40000), "pounds\nyen", 3)).toBe("Xin chào 你好");
    expect(f.pushed).toEqual([16000, 16000, 8000]);
    expect(f.contexts).toEqual(["pounds\nyen@3"]);
    expect(f.live.size).toBe(0);
    expect(f.openFiles()).toBe(0);
  });
  it("sets no context without words", () => {
    const f = fakeTinyasr();
    transcribeTinyasr(f.x, loadTinyasr(f.x, MODEL, new Uint8Array(1)), "vi", new Float32Array(10), "", 3);
    expect(f.contexts).toEqual([]);
  });
  it("gives the engine's reason for a bad model, a wrong language and a wrong version, and frees every buffer", () => {
    const f = fakeTinyasr();
    expect(() => loadTinyasr(f.x, new TextEncoder().encode("BAD"), new Uint8Array(1))).toThrow("tinyasr_load: not a tinyasr model file");
    const models = loadTinyasr(f.x, MODEL, new Uint8Array(1));
    expect(() => transcribeTinyasr(f.x, models, "fr", new Float32Array(10), "", 3)).toThrow("tinyasr_file_new: this model does not have the language given");
    expect(f.live.size).toBe(0);
    expect(() => loadTinyasr(fakeTinyasr({ version: 9 }).x, MODEL, new Uint8Array(1))).toThrow("tinyasr engine version 9, expected 10");
  });
});
