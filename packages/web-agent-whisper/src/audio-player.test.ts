import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createAudioPlayer, GAIN_RAMP_S, gainOf, RESUME_LIMIT_MS } from "./audio-player.js";
import { FakeAudioContext, flush } from "./kokoro-fakes.test-helpers.js";
import type { StopReason } from "./kokoro.types.js";

beforeEach(() => vi.useFakeTimers());
afterEach(() => vi.useRealTimers());

function player(ctx = new FakeAudioContext()) {
  const created = vi.fn(() => ctx);
  return { ctx, created, p: createAudioPlayer({ createContext: created, setTimeout: (f, ms) => setTimeout(f, ms), clearTimeout: (id) => clearTimeout(id) }) };
}
const never = new Promise<StopReason>(() => undefined);

describe("createAudioPlayer", () => {
  it("P1 plays a 24 kHz buffer with the samples and resolves 'end' on its end; one context per page", async () => {
    const { ctx, created, p } = player();
    const a = p.play(new Float32Array([0.1, 0.2]), 24000, never);
    await flush();
    const s = ctx.sources[0];
    expect(s.started).toBe(true);
    expect(s.buffer?.sampleRate).toBe(24000);
    expect(Array.from(s.buffer?.data ?? [])).toEqual([Float32Array.of(0.1)[0], Float32Array.of(0.2)[0]]);
    s.end();
    await expect(a).resolves.toEqual({ kind: "end" });
    const b = p.play(new Float32Array(1), 24000, never);
    await flush();
    ctx.sources[1].end();
    await expect(b).resolves.toEqual({ kind: "end" });
    expect(created).toHaveBeenCalledTimes(1);
  });
  it("P2 a suspended context is resumed first", async () => {
    const ctx = new FakeAudioContext();
    ctx.state = "suspended";
    const { p } = player(ctx);
    void p.play(new Float32Array(1), 24000, never);
    await flush();
    expect(ctx.resume).toHaveBeenCalledTimes(1);
    expect(ctx.sources).toHaveLength(1);
  });
  it("P3 a stop stops the source at once and resolves 'stop'", async () => {
    const { ctx, p } = player();
    let stop: (r: StopReason) => void = () => undefined;
    const stopped = new Promise<StopReason>((r) => (stop = r));
    const a = p.play(new Float32Array(10), 24000, stopped);
    await flush();
    stop("off");
    await Promise.resolve();
    expect(ctx.sources[0].stopped).toBe(true);
    await expect(a).resolves.toEqual({ kind: "stop", reason: "off" });
  });
  it("P4 a context that does not start in 5 s gives 'blocked'", async () => {
    const ctx = new FakeAudioContext();
    ctx.state = "suspended";
    ctx.resumeWith = new Promise(() => undefined);
    const { p } = player(ctx);
    const a = p.play(new Float32Array(1), 24000, never);
    await vi.advanceTimersByTimeAsync(RESUME_LIMIT_MS);
    await expect(a).resolves.toEqual({ kind: "blocked" });
    expect(ctx.sources).toHaveLength(0);
  });
  it("P5 empty samples end at once without a source", async () => {
    const { ctx, p } = player();
    await expect(p.play(new Float32Array(0), 24000, never)).resolves.toEqual({ kind: "end" });
    expect(ctx.sources).toHaveLength(0);
  });
  it("P6 one GainNode sits between every sound and the loudspeaker, made once per context", async () => {
    const { ctx, p } = player();
    p.setVolume(50);
    const a = p.play(new Float32Array([0.1]), 24000, never);
    await flush();
    expect(ctx.gains).toHaveLength(1);
    expect(ctx.gains[0].connected).toBe(ctx.destination);
    expect(ctx.gains[0].gain.value).toBe(0.25); // made at the loudness in force
    ctx.sources[0].end();
    await expect(a).resolves.toEqual({ kind: "end" });
    const b = p.play(new Float32Array([0.1]), 24000, never);
    await flush();
    expect(ctx.gains).toHaveLength(1); // the same gain for the second sound
    expect(ctx.sources[1].connected).toEqual([ctx.gains[0]]);
    ctx.sources[1].end();
    await expect(b).resolves.toEqual({ kind: "end" });
  });
  it("P7 setVolume ramps the gain of the playing sound: 50 % is -12 dB and 0 % is silence", async () => {
    const { ctx, p } = player();
    const a = p.play(new Float32Array([0.1]), 24000, never);
    await flush();
    p.setVolume(50);
    expect(ctx.gains[0].gain.setTargetAtTime).toHaveBeenLastCalledWith(0.25, 0, GAIN_RAMP_S);
    p.setVolume(0);
    expect(ctx.gains[0].gain.setTargetAtTime).toHaveBeenLastCalledWith(0, 0, GAIN_RAMP_S);
    p.setVolume(100);
    expect(ctx.gains[0].gain.setTargetAtTime).toHaveBeenLastCalledWith(1, 0, GAIN_RAMP_S);
    ctx.sources[0].end();
    await expect(a).resolves.toEqual({ kind: "end" });
  });
  it("P8 gainOf squares the volume: 50 % is 0.25, 100 % is 1, out-of-range values are clamped", () => {
    expect([gainOf(100), gainOf(50), gainOf(0), gainOf(150), gainOf(-5)]).toEqual([1, 0.25, 0, 1, 0]);
  });
});
