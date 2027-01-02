import { describe, expect, it, vi } from "vitest";
import {
  availableLanguages, badgeOf, chooseLanguage, chooseModel, findLanguage, hostLanguages, languageName,
  runtimeHints, voiceRuntimeHints,
} from "./speech-languages.js";
import type { SttModel } from "./runtime.types.js";

const model = (id: string, runtime: SttModel["runtime"], languages: string[]): SttModel =>
  ({ id, runtime, dir: id, languages, files: {} });
const EN = model("tinyasr-en", "tinyasr", ["en", "ru", "uk"]);
const VI = model("tinyasr-vi", "tinyasr", ["vi"]);
const ZH = model("tinyasr-zh", "tinyasr", ["zh"]);
const BASE = model("whisper-base.en", "transformers", ["en"]);

describe("speech languages", () => {
  it("lists each language once, in the order of models.json", () => {
    expect(availableLanguages([BASE, EN, VI, ZH])).toEqual(["en", "ru", "uk", "vi", "zh"]);
  });
  it("matches a code exactly, else by its primary language", () => {
    expect(findLanguage(["en", "zh"], "ZH")).toBe("zh");
    expect(findLanguage(["en", "zh"], "zh-Hant")).toBe("zh");
    expect(findLanguage(["en-US", "vi"], "en")).toBe("en-US");
    expect(findLanguage(["en"], "vi")).toBeUndefined();
  });
  it("chooses the saved choice, then the option, then the document language, then the first", () => {
    const list = ["en", "vi", "zh"];
    expect(chooseLanguage("vi", "zh", "en-US", list)).toBe("vi");
    expect(chooseLanguage("fr", "zh-Hant", "vi", list)).toBe("zh-Hant"); // the host's code is kept
    expect(chooseLanguage(undefined, "fr", "vi-VN", list)).toBe("vi");
    expect(chooseLanguage(undefined, undefined, "", list)).toBe("en");
  });
  it("keeps today's rule with no language list: the option or nothing", () => {
    expect(chooseLanguage("vi", "fr", "en", [])).toBe("fr");
    expect(chooseLanguage(undefined, undefined, "en", [])).toBeUndefined();
  });
  it("takes the first model that has the language; a model with no languages takes any", () => {
    expect(chooseModel([BASE, EN], "en")).toBe(BASE);
    expect(chooseModel([BASE, EN, VI], "vi")).toBe(VI);
    const multi = model("whisper-small", "transformers", []);
    expect(chooseModel([VI, multi], "fr")).toBe(multi);
    expect(chooseModel([VI], "fr")).toBeNull();
  });
  it("shows EN, VI, CN and the name of each language in that language", () => {
    expect(["en", "vi", "zh", "zh-Hant", "uk"].map(badgeOf)).toEqual(["EN", "VI", "CN", "CN", "UK"]);
    expect(languageName("vi")).toBe("Tiếng Việt");
    expect(languageName("zh")).toBe("中文");
    expect(languageName("x!")).toBe("x!");
  });
  it("keeps the host's language order, warns once about a code no model has, and falls back to all", () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => undefined);
    expect(hostLanguages(["en", "vi", "zh"], ["vi", "en"], ["en", "vi", "zh"], "voice")).toEqual(["vi", "en"]);
    expect(warn).not.toHaveBeenCalled();
    expect(hostLanguages(["en", "vi"], ["en", "fr"], ["en", "vi"], "speech")).toEqual(["en"]);
    expect(String(warn.mock.calls[0]?.[0])).toContain('no speech model with a runtime on this page has it');
    expect(String(warn.mock.calls[0]?.[0])).toContain('"fr"');
    // a listed language without a runtime has its own hint, no extra warning
    warn.mockClear();
    expect(hostLanguages(["en"], ["ru"], ["en", "ru"], "speech")).toEqual(["en"]);
    expect(warn).not.toHaveBeenCalled();
    expect(hostLanguages(["en", "vi"], ["fr"], ["en", "vi"], "voice")).toEqual(["en", "vi"]);
    warn.mockRestore();
  });
  it("names the import and the install command for a voice runtime that is missing", () => {
    const kitten = model("kitten-nano-en", "kitten", ["en"]);
    const kokoro = model("kokoro-v1.0", "kokoro", ["en"]);
    const pocket = model("pocket-vi", "pocket", ["vi"]);
    expect(voiceRuntimeHints([kitten], new Set())).toEqual([
      expect.stringContaining('import { kittenRuntime } from "@cuatoi/web-agent-whisper/kitten"'),
    ]);
    expect(voiceRuntimeHints([kitten], new Set())[0]).toContain("npm install kokoro-js@1.2.1");
    expect(voiceRuntimeHints([kokoro], new Set())[0]).toContain('import { kokoroRuntime } from "@cuatoi/web-agent-whisper/kokoro"');
    expect(voiceRuntimeHints([pocket], new Set())[0]).toContain('import { pocketRuntime } from "@cuatoi/web-agent-whisper/pocket"');
    expect(voiceRuntimeHints([pocket], new Set())[0]).not.toContain("kokoro-js");
    expect(voiceRuntimeHints([kitten], new Set(["kitten"]))).toEqual([]);
  });
  it("names the import for a TinyASR model without the runtime, once per runtime", () => {
    const lines = runtimeHints([BASE, VI, ZH], new Set(["transformers"]));
    expect(lines).toHaveLength(1);
    expect(lines[0]).toContain("(vi, zh)");
    expect(lines[0]).toContain('import { tinyasrRuntime } from "@cuatoi/web-agent-whisper/tinyasr"');
    expect(runtimeHints([BASE, VI], new Set(["transformers", "tinyasr"]))).toEqual([]);
  });
});
