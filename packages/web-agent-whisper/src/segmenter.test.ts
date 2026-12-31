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

  it("keeps every segment within 8 s when short speech, a long pause and more speech follow", () => {
    const e = run([[1000, S], [7500, Q], [1000, S], [9000, Q]]);
    for (const x of segs(e)) expect(x.audio.length).toBeLessThanOrEqual(128000);
    expect(breaks(e)).toHaveLength(1);
  });

  it("keeps every segment within 8 s when the last second of the audio lies after the limit", () => {
    // found by the random test: the hard cut once searched the last second of ALL the audio
    const e = run([[1728, Q], [7200, S], [2112, Q], [9088, S], [7712, Q], [9664, S], [3328, Q], [9000, Q]]);
    for (const x of segs(e)) expect(x.audio.length).toBeLessThanOrEqual(128000);
  });

  it("sends no break before the first speech", () => {
    expect(breaks(run([[30000, Q]]))).toHaveLength(0);
  });
});

/** A small seeded random number generator, so a failing plan can be replayed. */
function mulberry32(seed: number): () => number {
  let a = seed;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

describe("createSegmenter on random plans", () => {
  it("never loses or repeats confirmed speech, never exceeds 8 s, and breaks only after speech", () => {
    const rand = mulberry32(20261231);
    const pick = (lo: number, hi: number): number => lo + Math.floor(rand() * (hi - lo + 1));
    for (let n = 0; n < 200; n += 1) {
      const plan: [number, number][] = [];
      let voicedFlags: number[] = [];
      for (let i = pick(2, 5); i > 0; i -= 1) {
        const score = i % 2 === 0 ? S : Q;
        const frames = pick(1, score === S ? 300 : 260); // up to about 9.6 s of speech, 8.3 s of silence
        plan.push([frames * 32, score]);
        voicedFlags = voicedFlags.concat(new Array<number>(frames).fill(score));
      }
      plan.push([8200, Q]); // 8.2 s of silence at the end closes every confirmed segment
      voicedFlags = voicedFlags.concat(new Array<number>(Math.round(8200 / 32)).fill(Q));
      const label = `plan ${n}: ${JSON.stringify(plan)}`;
      const e = run(plan);

      // No segment is longer than 8 s.
      for (const x of segs(e)) expect(x.audio.length, label).toBeLessThanOrEqual(128000);

      // Every sample of a run of 6 or more voiced frames is inside exactly one segment.
      for (let f = 0; f < voicedFlags.length; ) {
        if (voicedFlags[f] !== 1) { f += 1; continue; }
        let g = f;
        while (g < voicedFlags.length && voicedFlags[g] === 1) g += 1;
        if (g - f >= 6) {
          const from = f * 512;
          const to = g * 512;
          let covered = 0;
          for (const x of segs(e)) {
            covered += Math.max(0, Math.min(to, x.start + x.audio.length) - Math.max(from, x.start));
          }
          expect(covered, `${label}, voiced run ${f}-${g}`).toBe(to - from);
        }
        f = g;
      }

      // A break comes only after speech, and never twice without speech in between.
      let heard = false;
      for (const ev of e) {
        if (ev.type === "hearing") heard = true;
        if (ev.type === "break") {
          expect(heard, label).toBe(true);
          heard = false;
        }
      }
    }
  });
});
