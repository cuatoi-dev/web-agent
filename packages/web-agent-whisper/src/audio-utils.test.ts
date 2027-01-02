import { describe, expect, it } from "vitest";
import { applyGain, cleanTranscript, folderUrl, formatElapsed, isSilent, limitPeak, overallPercent, shortenSilences } from "./audio-utils.js";

describe("isSilent", () => {
  it("is true for digital silence", () => expect(isSilent(new Float32Array(16000))).toBe(true));
  it("is true below the -60 dBFS threshold", () =>
    expect(isSilent(new Float32Array(16000).fill(0.0005))).toBe(true));
  it("is false for speech-level audio", () => expect(isSilent(new Float32Array(16000).fill(0.2))).toBe(false));
  it("skips non-finite samples", () => expect(isSilent(Float32Array.from([NaN, Infinity, 0.3, -0.3]))).toBe(false));
  it("is true for an empty recording", () => expect(isSilent(new Float32Array(0))).toBe(true));
});

describe("applyGain and limitPeak", () => {
  it("applies the fixed factor to every sample", () => {
    const g = applyGain(new Float32Array([0.25, -0.25]), 1.4);
    expect(g[0]).toBeCloseTo(0.35);
    expect(g[1]).toBeCloseTo(-0.35);
  });
  it("keeps a loud piece below 0.98 after the factor", () => {
    const low = limitPeak(new Float32Array([1, -1, 0.2]));
    expect(Math.max(...Array.from(low, Math.abs))).toBeCloseTo(0.98);
    expect(low[2] / low[0]).toBeCloseTo(0.2);
    const loud = applyGain(new Float32Array([0.9, -0.9, 0.2]), 1.9);
    expect(Math.max(...Array.from(loud, Math.abs))).toBeCloseTo(0.98);
    expect(loud[2] / loud[0]).toBeCloseTo(0.2 / 0.9);
    const quiet = applyGain(new Float32Array([0.1, -0.1]), 0.47);
    expect(quiet[0]).toBeCloseTo(0.047);
  });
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
  it("caps at 99 until ready", () => expect(overallPercent(new Map([["a", { loaded: 500, total: 100 }]]))).toBe(99));
  it("stays 0 while any expected file has not reported its size", () => {
    const files = new Map([["voices", { loaded: 5_000, total: 5_000 }]]);
    expect(overallPercent(files, ["model", "voices"])).toBe(0);
    files.set("model", { loaded: 5_000, total: 15_000 });
    expect(overallPercent(files, ["model", "voices"])).toBe(50);
    files.set("model", { loaded: 15_000, total: 15_000 });
    expect(overallPercent(files, ["model", "voices"])).toBe(99);
  });
});

describe("folderUrl", () => {
  it("resolves against the page and adds a trailing slash", () => {
    expect(folderUrl("/web-agent-whisper", "https://h.test/app/page")).toBe("https://h.test/web-agent-whisper/");
    expect(folderUrl("ort/", "https://h.test/app/")).toBe("https://h.test/app/ort/");
  });
  it("keeps an absolute folder URL", () =>
    expect(folderUrl("https://cdn.test/x/", "https://h.test/")).toBe("https://cdn.test/x/"));
});

/** Audio whose sample value is its own absolute index, so a lost, moved or repeated sample shows. */
function ramp(start: number, length: number): Float32Array {
  return Float32Array.from({ length }, (_, i) => start + i);
}

describe("shortenSilences", () => {
  const SPAN_A: [number, number] = [4800, 20000];

  it("returns the same audio when there is no speech span", () => {
    const a = ramp(0, 30000);
    expect(shortenSilences(a, 0, [])).toBe(a);
  });

  it("returns the same audio for one span with a lead and a trail", () => {
    const a = ramp(0, 28000); // lead 4800, trail 8000
    expect(shortenSilences(a, 0, [SPAN_A])).toBe(a);
  });

  it("keeps a gap of exactly 500 ms and shortens one of 501 ms by one sample", () => {
    const a = ramp(0, 60000);
    expect(shortenSilences(a, 0, [SPAN_A, [28000, 40000]])).toBe(a); // gap 8000
    const b = shortenSilences(a, 0, [SPAN_A, [28001, 40000]]); // gap 8001
    expect(b.length).toBe(a.length - 1);
  });

  it("keeps 250 ms on each side of one long gap and drops the middle", () => {
    const a = ramp(0, 60000);
    const out = shortenSilences(a, 0, [SPAN_A, [44000, 52000]]); // gap 24000 (1.5 s)
    expect(out.length).toBe(60000 - 16000);
    expect(out[20000 + 3999]).toBe(20000 + 3999); // last kept sample of the first 250 ms
    expect(out[20000 + 4000]).toBe(44000 - 4000); // first kept sample of the last 250 ms
  });

  it("shortens two gaps and leaves a short one between them", () => {
    const a = ramp(0, 100000);
    const spans: Array<[number, number]> = [[4800, 10000], [30000, 34000], [40000, 60000], [90000, 92000]];
    // gaps: 20000 (shorten), 6000 (keep), 30000 (shorten)
    const out = shortenSilences(a, 0, spans);
    expect(out.length).toBe(100000 - (20000 - 8000) - (30000 - 8000));
  });

  it("delivers every sample of every span unchanged and in order", () => {
    const a = ramp(1000, 90000);
    const spans: Array<[number, number]> = [[5800, 12000], [35000, 41000], [70000, 80000]];
    const out = shortenSilences(a, 1000, spans);
    for (let i = 1; i < out.length; i += 1) expect(out[i]).toBeGreaterThan(out[i - 1]);
    const present = new Set(out);
    for (const [s, e] of spans) for (let t = s; t < e; t += 1) expect(present.has(t), `sample ${t}`).toBe(true);
    expect(out[0]).toBe(1000); // the lead stays
    expect(out[out.length - 1]).toBe(1000 + 90000 - 1); // the trail stays
  });

  it("shortens a long silent lead when a part starts inside a gap", () => {
    const a = ramp(10000, 40000); // the part starts at 10000; the next speech starts at 40000
    const out = shortenSilences(a, 10000, [[40000, 49000]]);
    expect(out.length).toBe(40000 - (30000 - 8000));
    expect(out[0]).toBe(10000);
    expect(out[4000]).toBe(40000 - 4000);
  });

  it("handles a part cut at 28 s", () => {
    const a = ramp(0, 448000);
    const out = shortenSilences(a, 0, [[4800, 200000], [300000, 440000]]); // gap 100000
    expect(out.length).toBe(448000 - (100000 - 8000));
    expect(out[out.length - 1]).toBe(447999);
  });
});
