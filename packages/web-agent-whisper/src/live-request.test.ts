import { describe, expect, it } from "vitest";
import { createPart, requestFrom } from "./live-request.js";
import type { LiveRequest } from "./live.types.js";

function request(): LiveRequest {
  return {
    audio: Float32Array.from({ length: 1000 }, (_, i) => 5000 + i), // the sample value is its absolute position
    start: 5000,
    end: 6000,
    speechEnd: 5800,
    speech: [[5100, 5300], [5600, 5800]],
    final: false,
  };
}

describe("requestFrom", () => {
  it("returns the same request when the position is not after its start", () => {
    const r = request();
    expect(requestFrom(r, 5000)).toBe(r);
    expect(requestFrom(r, 4000)).toBe(r);
  });

  it("keeps every offset as a position in the original sound and slices only the audio", () => {
    const out = requestFrom(request(), 5400);
    expect(out.start).toBe(5400);
    expect(out.end).toBe(6000);
    expect(out.speechEnd).toBe(5800);
    expect(out.audio.length).toBe(600);
    expect(out.audio[0]).toBe(5400);
  });

  it("drops the spans before the position and clips the one that it cuts", () => {
    expect(requestFrom(request(), 5400).speech).toEqual([[5600, 5800]]);
    expect(requestFrom(request(), 5200).speech).toEqual([[5200, 5300], [5600, 5800]]);
  });

  it("gives an empty span list when the position is after all speech", () => {
    expect(requestFrom(request(), 5900).speech).toEqual([]);
  });
});

describe("createPart", () => {
  it("starts with nothing shown and nothing waiting", () => {
    const p = createPart(3, 700);
    expect(p).toMatchObject({ segId: 3, start: 700, shown: "", shownEnd: 700, pending: null, split: null, final: false });
  });
});
