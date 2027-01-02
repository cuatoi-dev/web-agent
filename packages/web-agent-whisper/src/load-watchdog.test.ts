import { describe, expect, it } from "vitest";
import { LOAD_STALL_MS, stallError, watchLoad } from "./load-watchdog.js";
import type { LoadClock, LoadTry } from "./load-watchdog.js";

/** A clock the test moves by hand, with a page that can be hidden. */
function fakeClock() {
  let now = 0;
  let hidden = false;
  const timers = new Map<number, { at: number; fn: () => void }>();
  const vis = new Set<() => void>();
  let id = 0;
  const clock: LoadClock = {
    setTimeout(fn, ms) {
      id += 1;
      timers.set(id, { at: now + ms, fn });
      return id;
    },
    clearTimeout(t) {
      timers.delete(t as number);
    },
    visible: () => !hidden,
    onVisibility(fn) {
      vis.add(fn);
      return () => vis.delete(fn);
    },
  };
  return {
    clock,
    timers,
    async advance(ms: number) {
      const end = now + ms;
      for (;;) {
        const due = [...timers.entries()].filter(([, t]) => t.at <= end).sort((a, b) => a[1].at - b[1].at)[0];
        if (!due) break;
        timers.delete(due[0]);
        now = due[1].at;
        due[1].fn();
        await Promise.resolve();
      }
      now = end;
      await new Promise((r) => setTimeout(r, 0));
    },
    setHidden(h: boolean) {
      hidden = h;
      for (const f of vis) f();
    },
  };
}

/** Tries the test settles by hand. */
function tries() {
  const made: Array<{ alive: () => void; resolve: () => void; reject: (e: Error) => void; ended: boolean; seen: boolean[] }> = [];
  const start = (alive: () => void): LoadTry => {
    let resolve!: () => void;
    let reject!: (e: Error) => void;
    const done = new Promise<void>((res, rej) => {
      resolve = res;
      reject = rej;
    });
    const t = { alive, resolve, reject, ended: false, seen: [] as boolean[] };
    made.push(t);
    return { done, end: () => { t.ended = true; }, visibility: (v) => t.seen.push(v) };
  };
  return { made, start };
}

describe("watchLoad", () => {
  it("a try with no sign of life is ended at 20 s; the second try loads and the caller sees no error", async () => {
    const c = fakeClock();
    const t = tries();
    const w = watchLoad(t.start, c.clock);
    await c.advance(LOAD_STALL_MS);
    expect(t.made).toHaveLength(2);
    expect(t.made[0].ended).toBe(true);
    t.made[1].resolve();
    await expect(w.promise).resolves.toBeUndefined();
  });

  it("two tries without a sign of life reject with a stall error by 40 s", async () => {
    const c = fakeClock();
    const t = tries();
    const w = watchLoad(t.start, c.clock);
    const got = w.promise.catch((e: unknown) => e);
    await c.advance(2 * LOAD_STALL_MS);
    expect(await got).toMatchObject({ stall: true });
    expect(t.made).toHaveLength(2);
    expect(t.made[1].ended).toBe(true);
  });

  it("signs of life keep a slow load going for 5 minutes", async () => {
    const c = fakeClock();
    const t = tries();
    const w = watchLoad(t.start, c.clock);
    for (let s = 0; s < 300; s += 10) {
      t.made[0].alive();
      await c.advance(10_000);
    }
    expect(t.made).toHaveLength(1);
    t.made[0].resolve();
    await expect(w.promise).resolves.toBeUndefined();
  });

  it("a stall error of the worker counts as the limit; any other error rejects at once", async () => {
    const c = fakeClock();
    const t = tries();
    const w = watchLoad(t.start, c.clock);
    t.made[0].reject(stallError("vad.onnx: no data for 20 s"));
    await c.advance(0);
    expect(t.made).toHaveLength(2);
    t.made[1].reject(new Error("tinyasr_load: bad file"));
    await expect(w.promise).rejects.toThrow("tinyasr_load: bad file");
  });

  it("a hidden page stops the count and tells the worker; on return the count starts from 0", async () => {
    const c = fakeClock();
    const t = tries();
    watchLoad(t.start, c.clock);
    await c.advance(15_000);
    c.setHidden(true);
    await c.advance(60_000);
    expect(t.made).toHaveLength(1);
    c.setHidden(false);
    await c.advance(15_000);
    expect(t.made).toHaveLength(1);
    expect(t.made[0].seen).toEqual([false, true]);
  });

  it("a ready that comes after the limit is ignored; cancel during the second try ends it and starts none", async () => {
    const c = fakeClock();
    const t = tries();
    const w = watchLoad(t.start, c.clock);
    await c.advance(LOAD_STALL_MS);
    t.made[0].resolve(); // late answer of the ended worker
    await c.advance(0);
    w.cancel("disposed");
    await expect(w.promise).rejects.toThrow("disposed");
    expect(t.made[1].ended).toBe(true);
    await c.advance(3 * LOAD_STALL_MS);
    expect(t.made).toHaveLength(2);
    expect(c.timers.size).toBe(0);
  });
});
