import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { FETCH_STALL_MS, installStallLimit } from "./stall-fetch.js";

/** A body the test feeds by hand. */
function handBody() {
  let ctrl!: ReadableStreamDefaultController<Uint8Array>;
  const body = new ReadableStream<Uint8Array>({ start: (c) => { ctrl = c; } });
  return { body, push: (n: number) => ctrl.enqueue(new Uint8Array(n)), end: () => ctrl.close() };
}

/** `fetch` that never answers until the signal aborts. */
function hangingFetch(): typeof fetch {
  return (_input, init) => new Promise((_res, rej) => {
    init?.signal?.addEventListener("abort", () => {
      const reason: unknown = init.signal?.reason;
      rej(reason instanceof Error ? reason : new Error(String(reason)));
    });
  });
}

describe("installStallLimit", () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  const clock = {
    setTimeout: (fn: () => void, ms: number) => setTimeout(fn, ms),
    clearTimeout: (id: unknown) => clearTimeout(id as ReturnType<typeof setTimeout>),
    now: () => Date.now(),
  };

  it("a request without an answer is aborted after 20 s with a stall error", async () => {
    const scope = { fetch: hangingFetch() };
    const limit = installStallLimit(scope, clock);
    const got = scope.fetch("https://s.test/m/silero_vad_v5.onnx").catch((e: unknown) => e);
    await vi.advanceTimersByTimeAsync(FETCH_STALL_MS);
    expect(await got).toMatchObject({ stall: true, message: "silero_vad_v5.onnx: no data for 20 s" });
    expect(limit.tripped()).toBe(true);
  });

  it("a body that stops in the middle fails the read with a stall error", async () => {
    const b = handBody();
    const scope = { fetch: (() => Promise.resolve(new Response(b.body))) as unknown as typeof fetch };
    installStallLimit(scope, clock);
    const res = await scope.fetch("https://s.test/m/vi.tzf.gz");
    const reader = res.body!.getReader();
    b.push(10);
    expect((await reader.read()).value?.length).toBe(10);
    const next = reader.read().catch((e: unknown) => e);
    await vi.advanceTimersByTimeAsync(FETCH_STALL_MS);
    expect(await next).toMatchObject({ stall: true });
  });

  it("a slow reader and an unread body are never a stall; bytes are reported as signs of life", async () => {
    const b = handBody();
    const scope = { fetch: (() => Promise.resolve(new Response(b.body, { status: 404 }))) as unknown as typeof fetch };
    const limit = installStallLimit(scope, clock);
    const onBytes = vi.fn();
    limit.onBytes = onBytes;
    const res = await scope.fetch("https://s.test/m/model.onnx");
    await vi.advanceTimersByTimeAsync(5 * FETCH_STALL_MS); // nobody reads
    expect(limit.tripped()).toBe(false);
    b.push(5);
    const reader = res.body!.getReader();
    await reader.read();
    await vi.advanceTimersByTimeAsync(5 * FETCH_STALL_MS); // a long compile between two reads
    expect(limit.tripped()).toBe(false);
    expect(onBytes).toHaveBeenCalledTimes(1);
  });

  it("a hidden page stops the limit; on return it counts from 0", async () => {
    const scope = { fetch: hangingFetch() };
    const limit = installStallLimit(scope, clock);
    const got = scope.fetch("https://s.test/m/a.onnx").catch((e: unknown) => e);
    await vi.advanceTimersByTimeAsync(15_000);
    limit.setVisible(false);
    await vi.advanceTimersByTimeAsync(60_000);
    limit.setVisible(true);
    await vi.advanceTimersByTimeAsync(15_000);
    expect(limit.tripped()).toBe(false);
    await vi.advanceTimersByTimeAsync(5_000);
    expect(await got).toMatchObject({ stall: true });
  });
});
