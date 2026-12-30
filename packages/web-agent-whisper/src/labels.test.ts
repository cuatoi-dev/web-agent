import { describe, expect, it } from "vitest";
import { DEFAULT_WHISPER_LABELS } from "./labels.js";

describe("DEFAULT_WHISPER_LABELS", () => {
  it("has a non-empty string for every key", () => {
    for (const v of Object.values(DEFAULT_WHISPER_LABELS)) {
      expect(typeof v).toBe("string");
      expect(v.length).toBeGreaterThan(0);
    }
  });
  it("loadingModel carries the {pct} placeholder", () =>
    expect(DEFAULT_WHISPER_LABELS.loadingModel).toContain("{pct}"));
  it("is frozen", () => expect(Object.isFrozen(DEFAULT_WHISPER_LABELS)).toBe(true));
});
