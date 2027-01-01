import { describe, expect, it, vi } from "vitest";
import { parseKokoroEntry, readKokoroEntry } from "./kokoro-manifest.js";

const GOOD = { version: 1, models: {}, kokoro: { dir: "kokoro-v1.0", file: "kokoro-v1.0.onnx", sha256: "a".repeat(64), voices: ["af_heart"] } };

describe("kokoro entry", () => {
  it("M1 reads a valid entry and ignores other fields", () => {
    expect(parseKokoroEntry(GOOD)).toEqual(GOOD.kokoro);
    expect(parseKokoroEntry({ ...GOOD, kokoro: { ...GOOD.kokoro, file: "onnx/model.onnx", dir: "kokoro-82m-v1.0" } })?.file).toBe("onnx/model.onnx");
  });
  it.each([
    ["no kokoro field", { version: 1, models: {} }],
    ["a dir with ..", { ...GOOD, kokoro: { ...GOOD.kokoro, dir: ".." } }],
    ["a file with ..", { ...GOOD, kokoro: { ...GOOD.kokoro, file: "../x.onnx" } }],
    ["a short sha256", { ...GOOD, kokoro: { ...GOOD.kokoro, sha256: "abc" } }],
    ["no voices", { ...GOOD, kokoro: { ...GOOD.kokoro, voices: [] } }],
    ["a voice with a slash", { ...GOOD, kokoro: { ...GOOD.kokoro, voices: ["../af"] } }],
  ])("M2 %s is not valid", (_n, raw) => {
    expect(parseKokoroEntry(raw)).toBeNull();
  });
  it("M3 readKokoroEntry asks with no-store and names the fix on a failure", async () => {
    const f = vi.fn(() => Promise.resolve(new Response(JSON.stringify({ version: 1, models: {} }))));
    await expect(readKokoroEntry("https://s.test/m/", f)).rejects.toThrow("without --no-kokoro");
    expect(f).toHaveBeenCalledWith("https://s.test/m/models.json", { cache: "no-store" });
  });
});
