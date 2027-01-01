import { describe, expect, it } from "vitest";
import {
  availableLanguages, badgeOf, chooseLanguage, chooseModel, findLanguage, languageName, runtimeHints,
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
  it("names the import for a TinyASR model without the runtime, once per runtime", () => {
    const lines = runtimeHints([BASE, VI, ZH], new Set(["transformers"]));
    expect(lines).toHaveLength(1);
    expect(lines[0]).toContain("(vi, zh)");
    expect(lines[0]).toContain('import { tinyasrRuntime } from "@cuatoi/web-agent-whisper/tinyasr"');
    expect(runtimeHints([BASE, VI], new Set(["transformers", "tinyasr"]))).toEqual([]);
  });
});
