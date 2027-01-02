import { describe, expect, it } from "vitest";
import {
  detectPocketLanguage, joinChunks, limitPeak, neutralStress, resolveSpeaker, rewriteVietnameseDates, speakerGain,
} from "./text.js";

describe("rewriteVietnameseDates", () => {
  it("rewrites ngày d/m (any case) when day is 1..31 and month is 1..12", () => {
    expect(rewriteVietnameseDates("Hàng giao vào ngày 15/1 lúc 10h30.")).toBe("Hàng giao vào ngày 15 tháng 1 lúc 10h30.");
    expect(rewriteVietnameseDates("Ngày 5/12")).toBe("Ngày 5 tháng 12");
    expect(rewriteVietnameseDates("NGÀY 01/02.")).toBe("NGÀY 01 tháng 02.");
    expect(rewriteVietnameseDates("ngày 31/12 và ngày 1/1")).toBe("ngày 31 tháng 12 và ngày 1 tháng 1");
    // decomposed NFC form of "ngày"
    expect(rewriteVietnameseDates("nga\u0300y 15/1")).toBe("ngày 15 tháng 1");
  });

  it("leaves full dates, fractions, out-of-range numbers, and non-date tokens untouched", () => {
    expect(rewriteVietnameseDates("ngày 15/1/2027")).toBe("ngày 15/1/2027");
    expect(rewriteVietnameseDates("giảm 1/2 giá")).toBe("giảm 1/2 giá");
    expect(rewriteVietnameseDates("15/1 lúc 10h30")).toBe("15/1 lúc 10h30");
    expect(rewriteVietnameseDates("ngày 32/1")).toBe("ngày 32/1");
    expect(rewriteVietnameseDates("ngày 15/13")).toBe("ngày 15/13");
    expect(rewriteVietnameseDates("ngày 0/5")).toBe("ngày 0/5");
    expect(rewriteVietnameseDates("ngày 15/0")).toBe("ngày 15/0");
    expect(rewriteVietnameseDates("ngày 15/120")).toBe("ngày 15/120");
    expect(rewriteVietnameseDates("từngày 15/1")).toBe("từngày 15/1");
  });
});

describe("pocket text helpers", () => {
  it("detects vi and zh primary languages and rejects others", () => {
    expect(detectPocketLanguage(["vi"])).toBe("vi");
    expect(detectPocketLanguage(["zh-CN"])).toBe("zh");
    expect(() => detectPocketLanguage(["fr"])).toThrow('not "fr"');
  });

  it("resolves default and named speakers and rejects unknown names", () => {
    expect(resolveSpeaker("vi", undefined)).toEqual({ speaker: "female", voiceId: 1 });
    expect(resolveSpeaker("vi", "male")).toEqual({ speaker: "male", voiceId: 0 });
    expect(resolveSpeaker("zh", undefined)).toEqual({ speaker: "female-2", voiceId: 1 });
    expect(resolveSpeaker("zh", "male-1")).toEqual({ speaker: "male-1", voiceId: 0 });
    expect(() => resolveSpeaker("vi", "nobody")).toThrow("female, male");
    expect(() => resolveSpeaker("zh", "female")).toThrow("female-2, male-1");
  });

  it("builds neutral [1, 0, 0] stress rows for Chinese tokens", () => {
    expect(Array.from(neutralStress(3))).toEqual([1, 0, 0, 1, 0, 0, 1, 0, 0]);
  });

  it("gives an unknown speaker a gain of 1", () => {
    expect(speakerGain("vi", "unknown")).toBe(1);
    expect(speakerGain("zh", "unknown")).toBe(1);
  });

  it("limits peak above 0.98 and joins chunks in order", () => {
    const loud = limitPeak(new Float32Array([2, -1, 0.5]));
    expect(loud[0]).toBeCloseTo(0.98);
    expect(loud[1]).toBeCloseTo(-0.49);
    const quiet = limitPeak(new Float32Array([0.5, -0.25]));
    expect(Array.from(quiet)).toEqual([0.5, -0.25]);
    expect(Array.from(joinChunks([new Float32Array([1, 2]), new Float32Array([3])]))).toEqual([1, 2, 3]);
  });
});
