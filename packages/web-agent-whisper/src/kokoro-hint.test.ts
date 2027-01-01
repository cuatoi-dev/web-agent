import { afterEach, describe, expect, it, vi } from "vitest";
import { hasKokoroModel, warnMissingKokoro } from "./kokoro-hint.js";
import { kokoroRuntime } from "./kokoro.js";
import { kokoroOf } from "./kokoro-link.js";
import { createAgentVoice } from "./voice.js";

afterEach(() => { vi.unstubAllGlobals(); vi.restoreAllMocks(); });

describe("Kokoro without its runtime", () => {
  it("knows a Kokoro voice in models.json: the kokoro field or a tts entry", () => {
    expect(hasKokoroModel({ version: 1, kokoro: { dir: "kokoro-v1.0" } })).toBe(true);
    expect(hasKokoroModel({ version: 1, tts: [{ runtime: "kitten" }, { runtime: "kokoro" }] })).toBe(true);
    expect(hasKokoroModel({ version: 1, tts: [{ runtime: "kitten" }] })).toBe(false);
    expect(hasKokoroModel(null)).toBe(false);
  });
  it("warns once per model folder, naming the import and the install command", async () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => undefined);
    vi.stubGlobal("fetch", vi.fn(() => Promise.resolve(new Response(JSON.stringify({ version: 1, kokoro: {} })))));
    await warnMissingKokoro("https://s.test/hint/models/");
    await warnMissingKokoro("https://s.test/hint/models/");
    expect(warn).toHaveBeenCalledTimes(1);
    expect(String(warn.mock.calls[0][0])).toContain('npm install kokoro-js@1.2.1');
    expect(String(warn.mock.calls[0][0])).toContain('import { kokoroRuntime } from "@cuatoi/web-agent-whisper/kokoro"');
  });
  it("agentVoice() without kokoroRuntime() asks for no Kokoro engine and reports the folder", () => {
    const missingKokoro = vi.fn();
    createAgentVoice({}, {
      getSynthesis: () => null,
      createUtterance: () => { throw new Error("not used"); },
      documentLang: () => "en-US",
      setTimeout: (fn, ms) => setTimeout(fn, ms),
      clearTimeout: (id) => clearTimeout(id),
      baseURI: () => "https://shop.test/app/",
      kokoro: kokoroOf([]),
      missingKokoro,
      player: () => { throw new Error("not used"); },
    });
    expect(missingKokoro).toHaveBeenCalledWith("https://shop.test/web-agent-whisper/models/");
  });
  it("kokoroRuntime() is found in the runtimes list", () => {
    const rt = kokoroRuntime();
    expect(rt.id).toBe("kokoro");
    expect(kokoroOf([{ id: "other" }, rt])).toBeTypeOf("function");
    expect(kokoroOf([{ id: "kokoro" }])).toBeNull(); // only the object kokoroRuntime() made
  });
});
