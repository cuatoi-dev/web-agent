import { describe, expect, it, vi } from "vitest";
import { createSegmenter } from "./segmenter.js";
import type { SegmentEvent, SegmenterSettings } from "./types.js";

type At = SegmentEvent & { at: number };
type Req = At & Extract<SegmentEvent, { type: "request" }>;
const S = 1;
const Q = 0;
const MAX_PART = 448000; // 28 s at 16 kHz

/** Plan: [[ms, score]]. The sample value is its own index, so a lost or repeated sample shows. */
function run(plan: [number, number][], settings?: Partial<SegmenterSettings>): At[] {
  const events: At[] = [];
  let n = 0;
  const onFrame = createSegmenter((e) => events.push({ ...e, at: n / 16 }), settings);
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
const reqs = (e: At[]) => e.filter((x): x is Req => x.type === "request");
const closes = (e: At[]) => e.filter((x): x is At & Extract<SegmentEvent, { type: "close" }> => x.type === "close");
const hearings = (e: At[]) => e.filter((x) => x.type === "hearing");

describe("createSegmenter", () => {
  it("gives hearing, one request at the pause and one close at sendAfterMs for one second of speech", () => {
    const e = run([[1000, S], [3000, Q]]);
    expect(e.map((x) => x.type)).toEqual(["hearing", "request", "close"]);
    expect(reqs(e)[0].at).toBeGreaterThan(1450);
    expect(reqs(e)[0].at).toBeLessThan(1600);
    expect(closes(e)[0].at).toBeGreaterThan(2950);
    expect(closes(e)[0].at).toBeLessThan(3100);
    expect(reqs(e)[0].final).toBe(false);
  });

  it("keeps two pauses of 1 s inside one message, with one growing request per pause", () => {
    const e = run([[1000, S], [1000, Q], [1000, S], [1000, Q], [1000, S], [2500, Q]]);
    expect(closes(e)).toHaveLength(1);
    expect(hearings(e)).toHaveLength(1);
    const r = reqs(e);
    expect(r).toHaveLength(3);
    for (const x of r) {
      expect(x.part).toBe(r[0].part);
      expect(x.start).toBe(0);
    }
    expect(r[1].end).toBeGreaterThan(r[0].end);
    expect(r[2].end).toBeGreaterThan(r[1].end);
    expect(r[2].audio.length).toBe(r[2].end);
  });

  it("does not request the same speech twice", () => {
    const e = run([[1000, S], [6000, Q]]);
    expect(reqs(e)).toHaveLength(1);
  });

  it("closes after sendAfterMs of 5000 and not before", () => {
    expect(closes(run([[1000, S], [4500, Q]], { sendAfterMs: 5000 }))).toHaveLength(0);
    const e = run([[1000, S], [5500, Q]], { sendAfterMs: 5000 });
    expect(closes(e)).toHaveLength(1);
    expect(closes(e)[0].at).toBeGreaterThanOrEqual(6000);
  });

  it("raises sendAfterMs to pauseMs with one warning when it is smaller", () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => undefined);
    const e = run([[1000, S], [1500, Q]], { pauseMs: 800, sendAfterMs: 300 });
    expect(warn).toHaveBeenCalledTimes(1);
    expect(String(warn.mock.calls[0][0])).toContain("sendAfterMs");
    expect(String(warn.mock.calls[0][0])).toContain("800");
    expect(closes(e)).toHaveLength(1);
    expect(closes(e)[0].at).toBeGreaterThan(1700); // not 300 ms after the speech
    expect(e.map((x) => x.type)).toEqual(["hearing", "request", "close"]); // the request comes first
    warn.mockRestore();
  });

  it("gives nothing for 20 s of silence", () => {
    expect(run([[20000, Q]])).toHaveLength(0);
  });

  it("gives nothing for a sound shorter than 6 frames", () => {
    expect(run([[3000, Q], [160, S], [4000, Q]])).toHaveLength(0);
  });

  it("ignores a click after a pause: no second request, and the close is not delayed", () => {
    const e = run([[1000, S], [1000, Q], [96, S], [2500, Q]]);
    expect(reqs(e)).toHaveLength(1);
    expect(closes(e)).toHaveLength(1);
    expect(closes(e)[0].at).toBeLessThan(3200);
  });

  it("starts a part 300 ms before the first voiced frame", () => {
    const e = run([[960, Q], [1000, S], [2500, Q]]); // 960 ms = 30 whole frames
    expect(reqs(e)[0].start).toBe(960 * 16 - 300 * 16);
  });

  it("cuts 40 s of speech at 28 s or less, with no lost or repeated sample", () => {
    const e = run([[40000, S], [2500, Q]]);
    const r = reqs(e);
    expect(r).toHaveLength(2);
    expect(r[0].final).toBe(true);
    expect(r[0].audio.length).toBeLessThanOrEqual(MAX_PART);
    expect(r[0].start + r[0].audio.length).toBe(r[1].start);
    expect(r[1].audio[0]).toBe(r[1].start);
    expect(r[1].end).toBeGreaterThanOrEqual(40000 * 16 - 512);
    expect(r[1].final).toBe(false);
    expect(closes(e)).toHaveLength(1);
    expect(closes(e)[0].part).toBe(r[1].part);
    expect(hearings(e)).toHaveLength(1);
  });

  it("cuts right after a pause that was already requested near 28 s, so no word is requested twice", () => {
    const e = run([[27520, S], [600, Q], [1000, S], [2500, Q]]);
    const r = reqs(e);
    const first = r[0]; // the pause request
    const cut = r.find((x) => x.final && x.part === first.part && x !== first);
    expect(cut).toBeDefined();
    expect(cut!.speechEnd).toBe(first.speechEnd); // the cut adds no speech
    const next = r.find((x) => x.part !== first.part);
    expect(next).toBeDefined();
    expect(next!.start).toBeGreaterThanOrEqual(27520 * 16);
    expect(cut!.start + cut!.audio.length).toBe(next!.start);
  });

  it("gives two messages when the silence is longer than sendAfterMs", () => {
    const e = run([[1000, S], [3000, Q], [1000, S], [3000, Q]]);
    expect(closes(e)).toHaveLength(2);
    expect(hearings(e)).toHaveLength(2);
    expect(reqs(e)).toHaveLength(2);
    expect(reqs(e)[1].start).toBeGreaterThan(reqs(e)[0].end);
  });

  it("gives the voiced spans: a gap of 500 ms or less joins two spans, a longer one splits them", () => {
    const joined = run([[1000, S], [400, Q], [1000, S], [2500, Q]]); // 13 silent frames: a gap of 416 ms
    expect(reqs(joined)).toHaveLength(1);
    expect(reqs(joined)[0].speech).toEqual([[0, (31 + 13 + 31) * 512]]);
    const split = reqs(run([[1000, S], [1500, Q], [1000, S], [600, Q]]));
    expect(split).toHaveLength(2);
    expect(split[0].speech).toEqual([[0, 31 * 512]]);
    expect(split[1].speech).toEqual([[0, 31 * 512], [(31 + 47) * 512, (31 + 47 + 31) * 512]]);
  });

  it("does not count a click as a speech span", () => {
    const e = run([[1000, S], [1000, Q], [96, S], [2500, Q]]);
    expect(reqs(e)).toHaveLength(1);
    expect(reqs(e)[0].speech).toEqual([[0, 31 * 512]]);
  });

  it("cuts the spans at the 28 s cut: the left ones end at the cut, the right ones start at it", () => {
    const r = reqs(run([[40000, S], [2500, Q]]));
    expect(r).toHaveLength(2);
    expect(r[0].speech).toEqual([[0, r[0].end]]);
    expect(r[1].speech[0][0]).toBe(r[1].start);
    expect(r[1].speech[r[1].speech.length - 1][1]).toBe(r[1].speechEnd);
  });

  it("sends no close before the first speech", () => {
    expect(closes(run([[30000, Q]]))).toHaveLength(0);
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

/** True when the requests together hold every sample of [from, to). */
function covers(requests: Req[], from: number, to: number): boolean {
  const spans = requests.map((x) => [x.start, x.start + x.audio.length] as const).sort((a, b) => a[0] - b[0]);
  let at = from;
  for (const [s, e] of spans) {
    if (s > at) break;
    if (e > at) at = e;
    if (at >= to) return true;
  }
  return at >= to;
}

describe("createSegmenter on random plans", () => {
  it("never loses confirmed speech, never exceeds 28 s per request, and closes only after hearing", () => {
    const rand = mulberry32(20270101);
    const pick = (lo: number, hi: number): number => lo + Math.floor(rand() * (hi - lo + 1));
    for (let n = 0; n < 100; n += 1) {
      const plan: [number, number][] = [];
      let flags: number[] = [];
      for (let i = pick(2, 6); i > 0; i -= 1) {
        const score = i % 2 === 0 ? S : Q;
        const frames = pick(1, score === S ? 1000 : 120); // up to 32 s of speech and 3.8 s of silence
        plan.push([frames * 32, score]);
        flags = flags.concat(new Array<number>(frames).fill(score));
      }
      plan.push([2500, Q]); // longer than sendAfterMs: closes every message
      flags = flags.concat(new Array<number>(Math.round(2500 / 32)).fill(Q));
      const label = `plan ${n}: ${JSON.stringify(plan)}`;
      const e = run(plan);
      const r = reqs(e);

      for (const x of r) expect(x.audio.length, label).toBeLessThanOrEqual(MAX_PART);

      // The spans lie inside the request, in order, and are more than 500 ms apart.
      for (const x of r) {
        for (let i = 0; i < x.speech.length; i += 1) {
          const [s, end] = x.speech[i];
          expect(s, label).toBeGreaterThanOrEqual(x.start);
          expect(end, label).toBeLessThanOrEqual(x.end);
          expect(end, label).toBeGreaterThan(s);
          if (i > 0) expect(s - x.speech[i - 1][1], label).toBeGreaterThan(8000);
        }
      }

      // The segmenter requests every part before it closes it (Live relies on this).
      const requested = new Set<number>();
      for (const ev of e) {
        if (ev.type === "request") requested.add(ev.part);
        if (ev.type === "close") expect(requested.has(ev.part), `${label}: close of part ${ev.part}`).toBe(true);
      }

      // Every run of 6 or more voiced frames is inside the requests.
      for (let f = 0; f < flags.length; ) {
        if (flags[f] !== 1) { f += 1; continue; }
        let g = f;
        while (g < flags.length && flags[g] === 1) g += 1;
        if (g - f >= 6) expect(covers(r, f * 512, g * 512), `${label}, voiced run ${f}-${g}`).toBe(true);
        f = g;
      }

      // A close comes only after hearing, and never twice without speech in between.
      let heard = false;
      for (const ev of e) {
        if (ev.type === "hearing") {
          expect(heard, label).toBe(false);
          heard = true;
        }
        if (ev.type === "close") {
          expect(heard, label).toBe(true);
          heard = false;
        }
      }
      expect(heard, label).toBe(false); // the last silence closed every message
    }
  });
});
