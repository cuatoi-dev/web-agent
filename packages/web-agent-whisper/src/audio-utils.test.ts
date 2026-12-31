import { describe, expect, it } from "vitest";
import { cleanTranscript, folderUrl, formatElapsed, isSilent, overallPercent } from "./audio-utils.js";

describe("isSilent", () => {
  it("is true for digital silence", () => expect(isSilent(new Float32Array(16000))).toBe(true));
  it("is true below the -60 dBFS threshold", () =>
    expect(isSilent(new Float32Array(16000).fill(0.0005))).toBe(true));
  it("is false for speech-level audio", () => expect(isSilent(new Float32Array(16000).fill(0.2))).toBe(false));
  it("skips non-finite samples", () => expect(isSilent(Float32Array.from([NaN, Infinity, 0.3, -0.3]))).toBe(false));
  it("is true for an empty recording", () => expect(isSilent(new Float32Array(0))).toBe(true));
});

describe("cleanTranscript", () => {
  it("trims", () => expect(cleanTranscript("  hello world ")).toBe("hello world"));
  it("blanks bracket-only transcripts", () => {
    expect(cleanTranscript(" [BLANK_AUDIO] ")).toBe("");
    expect(cleanTranscript("(silence)")).toBe("");
    expect(cleanTranscript("[Music] [Applause]")).toBe("");
  });
  it("removes [BLANK_AUDIO] wherever it is", () => {
    expect(cleanTranscript("[BLANK_AUDIO] hello")).toBe("hello");
    expect(cleanTranscript("hello [BLANK_AUDIO] world")).toBe("hello world");
    expect(cleanTranscript("hello [BLANK_AUDIO]")).toBe("hello");
  });
  it("keeps brackets next to real words", () => expect(cleanTranscript("[Music] hello")).toBe("[Music] hello"));
});

describe("formatElapsed", () => {
  it("formats m:ss", () => {
    expect(formatElapsed(0)).toBe("0:00");
    expect(formatElapsed(7.9)).toBe("0:07");
    expect(formatElapsed(125)).toBe("2:05");
    expect(formatElapsed(-3)).toBe("0:00");
  });
});

describe("overallPercent", () => {
  it("sums loaded over total across files", () =>
    expect(overallPercent(new Map([["a", { loaded: 50, total: 100 }], ["b", { loaded: 0, total: 300 }]]))).toBe(12));
  it("is 0 when no total is known", () => expect(overallPercent(new Map([["a", { loaded: 5, total: 0 }]]))).toBe(0));
  it("caps at 100", () => expect(overallPercent(new Map([["a", { loaded: 500, total: 100 }]]))).toBe(100));
});

describe("folderUrl", () => {
  it("resolves against the page and adds a trailing slash", () => {
    expect(folderUrl("/web-agent-whisper", "https://h.test/app/page")).toBe("https://h.test/web-agent-whisper/");
    expect(folderUrl("ort/", "https://h.test/app/")).toBe("https://h.test/app/ort/");
  });
  it("keeps an absolute folder URL", () =>
    expect(folderUrl("https://cdn.test/x/", "https://h.test/")).toBe("https://cdn.test/x/"));
});
