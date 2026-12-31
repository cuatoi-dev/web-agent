import { describe, expect, it } from "vitest";
import { createSegmenter } from "./segmenter.js";
import type { SegmentEvent } from "./types.js";

type At = SegmentEvent & { at: number };
const S = 1;
const Q = 0;

/** Plan: [[ms, score]]. The sample value is its own index, so a lost or repeated sample shows. */
function run(plan: [number, number][]): At[] {
  const events: At[] = [];
  let n = 0;
  const onFrame = createSegmenter((e) => events.push({ ...e, at: n / 16 }));
  for (const [ms, score] of plan) {
    for (let i = 0; i < Math.round(ms / 32); i += 1) {
      const a = new Float32Array(512);
      for (let k = 0; k < 512; k += 1) a[k] = n + k;
      n += 512;
      onFrame(a, score);
    }
  }
  return events;
}
const segs = (e: At[]) => e.filter((x): x is At & Extract<SegmentEvent, { type: "segment" }> => x.type === "segment");
const breaks = (e: At[]) => e.filter((x) => x.type === "break");

describe("createSegmenter", () => {
  it("gives one segment and one break together for one second of speech", () => {
    const e = run([[1000, S], [10000, Q]]);
    expect(segs(e)).toHaveLength(1);
    expect(breaks(e)).toHaveLength(1);
    expect(segs(e)[0].at).toBe(breaks(e)[0].at);
    expect(breaks(e)[0].at).toBeGreaterThan(8000);
    expect(breaks(e)[0].at).toBeLessThan(9500);
  });

  it("emits hearing once speech is confirmed, before the segment", () => {
    const e = run([[1000, S], [10000, Q]]);
    expect(e.map((x) => x.type)).toEqual(["hearing", "segment", "break"]);
  });

  it("splits 8.1 s of speech in two contiguous parts that hold every sample once", () => {
    const e = run([[8100, S], [10000, Q]]);
    expect(segs(e)).toHaveLength(2);
    expect(breaks(e)).toHaveLength(1);
    const [a, b] = segs(e);
    expect(a.start + a.audio.length).toBe(b.start);
    expect(b.start + b.audio.length).toBeGreaterThanOrEqual(8096 * 16);
  });

  it("keeps the rest after a hard cut as a confirmed segment", () => {
    const e = run([[8100, S], [10000, Q]]);
    const [, b] = segs(e);
    expect(b.audio.length).toBeGreaterThan(0);
    expect(e.filter((x) => x.type === "hearing")).toHaveLength(1);
  });

  it("cuts 30 s of continuous speech at 8 s or less with no lost or repeated sample", () => {
    const e = run([[30000, S], [9000, Q]]);
    let p = 0;
    for (const s of segs(e)) {
      expect(s.start).toBe(p);
      expect(s.audio[0]).toBe(p);
      p += s.audio.length;
      expect(s.audio.length).toBeLessThanOrEqual(128000);
    }
    expect(p).toBeGreaterThanOrEqual(30000 * 16 - 512);
    expect(breaks(e)).toHaveLength(1);
  });

  it("gives nothing for 20 s of silence", () => {
    expect(run([[20000, Q]])).toHaveLength(0);
  });

  it("gives nothing for a sound shorter than 6 frames", () => {
    expect(run([[3000, Q], [160, S], [20000, Q]])).toHaveLength(0);
  });

  it("splits speech at a pause", () => {
    const e = run([[4000, S], [600, Q], [2000, S], [9000, Q]]);
    expect(segs(e)).toHaveLength(2);
    expect(breaks(e)).toHaveLength(1);
  });

  it("does not restart the break wait for a click after speech", () => {
    const e = run([[4000, S], [4000, Q], [96, S], [9000, Q]]);
    expect(breaks(e)).toHaveLength(1);
    expect(breaks(e)[0].at).toBe(12000);
  });

  it("keeps a segment of 7.6 s within 8 s", () => {
    const e = run([[7600, S], [9000, Q]]);
    expect(segs(e)[0].audio.length).toBeLessThanOrEqual(128000);
  });

  it("keeps every segment within 8 s when the lead-in is added to 7.7 s of speech", () => {
    const e = run([[500, Q], [7700, S], [9000, Q]]);
    for (const s of segs(e)) expect(s.audio.length).toBeLessThanOrEqual(128000);
  });

  it("starts a segment 300 ms before the first voiced frame", () => {
    const e = run([[960, Q], [1000, S], [10000, Q]]); // 960 ms = 30 whole frames
    expect(segs(e)[0].start).toBe(960 * 16 - 300 * 16);
  });

  it("sends no break before the first speech", () => {
    expect(breaks(run([[30000, Q]]))).toHaveLength(0);
  });
});
