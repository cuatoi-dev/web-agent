import { describe, expect, it, vi } from "vitest";
import { cachedFetch as cachedFetchInto, CACHE_LIMIT_MS, sha256Hex } from "./cached-fetch.js";
import { KOKORO_CACHE } from "./kokoro-model.js";
import type { CacheSlot } from "./kokoro.types.js";
import { FakeCacheStorage, streamResponse } from "./kokoro-fakes.test-helpers.js";

const MODEL_CACHE = KOKORO_CACHE.name;
const URL_A = "https://s.test/m/kokoro-v1.0/kokoro-v1.0.onnx";
const URL_B = "https://s.test/m/tinyasr-vi/vi.tzf.gz";

/** C1-C8: the slot Kokoro uses, one model at a time. */
function cachedFetch(
  url: string, sha256: string, d: Parameters<typeof cachedFetchInto>[2], onBytes: Parameters<typeof cachedFetchInto>[3],
) {
  return cachedFetchInto(url, sha256, d, onBytes, KOKORO_CACHE);
}
const bytes = new Uint8Array(1000).map((_, i) => i % 251);

function deps(over: Partial<Parameters<typeof cachedFetch>[2]> = {}) {
  const caches = new FakeCacheStorage();
  let t = 0;
  const fetch = vi.fn(() => Promise.resolve(streamResponse(bytes, 4)));
  const writes: Promise<void>[] = [];
  const later = (job: () => Promise<void>): void => { writes.push(job()); };
  const sleep = (ms: number): Promise<void> => new Promise((r) => setTimeout(r, ms));
  return { caches, fetch, written: () => Promise.all(writes), d: { fetch, caches, digest: sha256Hex, now: () => (t += 300), sleep, later, ...over } };
}

describe("cachedFetch", () => {
  it("C1 downloads with no-store, checks the hash and stores under url?v=sha", async () => {
    const sha = await sha256Hex(bytes);
    const { caches, fetch, written, d } = deps();
    const onBytes = vi.fn();
    expect(await cachedFetch(URL_A, sha, d, onBytes)).toEqual(bytes);
    expect(fetch).toHaveBeenCalledWith(URL_A, { cache: "no-store" });
    await written(); // the write runs after "ready"
    expect([...(await caches.open(MODEL_CACHE)).entries.keys()]).toEqual([`${URL_A}?v=${sha}`]);
    expect(onBytes).toHaveBeenLastCalledWith(1000, 1000);
    expect(onBytes.mock.calls.length).toBeGreaterThan(2); // progress while bytes arrive
  });
  it("C2 a cache hit makes 0 network requests", async () => {
    const sha = await sha256Hex(bytes);
    const { fetch, d } = deps();
    await cachedFetch(URL_A, sha, d, () => undefined);
    fetch.mockClear();
    expect(await cachedFetch(URL_A, sha, d, () => undefined)).toEqual(bytes);
    expect(fetch).not.toHaveBeenCalled();
  });
  it("C3 a new sha256 downloads again and deletes the old entry", async () => {
    const sha = await sha256Hex(bytes);
    const { caches, fetch, written, d } = deps();
    await cachedFetch(URL_A, sha, d, () => undefined);
    await written(); // the write runs after "ready"
    const other = new Uint8Array(500).fill(7);
    fetch.mockImplementation(() => Promise.resolve(streamResponse(other)));
    const sha2 = await sha256Hex(other);
    await cachedFetch(URL_A, sha2, d, () => undefined);
    await written(); // the write runs after "ready"
    expect([...(await caches.open(MODEL_CACHE)).entries.keys()]).toEqual([`${URL_A}?v=${sha2}`]);
  });
  it("C4 a full storage is ignored: the bytes are returned, no error", async () => {
    const sha = await sha256Hex(bytes);
    const { caches, d } = deps();
    (await caches.open(MODEL_CACHE)).failPut = true;
    await expect(cachedFetch(URL_A, sha, d, () => undefined)).resolves.toEqual(bytes);
  });
  it("C5 a damaged file fails with 'damaged' and is not stored", async () => {
    const { caches, d } = deps();
    await expect(cachedFetch(URL_A, "0".repeat(64), d, () => undefined)).rejects.toThrow("is damaged");
    expect((await caches.open(MODEL_CACHE)).entries.size).toBe(0);
  });
  it("C6 HTTP 404 fails with the file name", async () => {
    const { d } = deps({ fetch: vi.fn(() => Promise.resolve(new Response("no", { status: 404 }))) });
    await expect(cachedFetch(URL_A, "a".repeat(64), d, () => undefined)).rejects.toThrow("kokoro-v1.0.onnx: HTTP 404");
  });
  it("C7 no cache and no digest (plain HTTP page): the download still works", async () => {
    const { d } = deps({ caches: null, digest: null });
    await expect(cachedFetch(URL_A, "a".repeat(64), d, () => undefined)).resolves.toEqual(bytes);
  });
  it("C8 no Content-Length: progress reports total 0 until the last byte", async () => {
    const onBytes = vi.fn();
    const { d } = deps({ fetch: vi.fn(() => Promise.resolve(streamResponse(bytes, 4, false))), digest: null });
    await cachedFetch(URL_A, "a".repeat(64), d, onBytes);
    expect(onBytes.mock.calls.slice(0, -1).every(([, total]) => total === 0)).toBe(true);
    expect(onBytes).toHaveBeenLastCalledWith(1000, 1000);
  });
  it("C9 a per-file slot keeps the other files and replaces only an older copy of the same address", async () => {
    const slot: CacheSlot = { name: "per-file", perFile: true };
    const sha = await sha256Hex(bytes);
    const { caches, fetch, written, d } = deps();
    await cachedFetchInto(URL_A, sha, d, () => undefined, slot);
    await written(); // the write runs after "ready"
    await cachedFetchInto(URL_B, sha, d, () => undefined, slot);
    await written(); // the write runs after "ready"
    const other = new Uint8Array(500).fill(7);
    fetch.mockImplementation(() => Promise.resolve(streamResponse(other)));
    const sha2 = await sha256Hex(other);
    await cachedFetchInto(URL_A, sha2, d, () => undefined, slot);
    await written(); // the write runs after "ready"
    expect([...(await caches.open("per-file")).entries.keys()].sort()).toEqual([`${URL_A}?v=${sha2}`, `${URL_B}?v=${sha}`]);
    expect((await caches.open(MODEL_CACHE)).entries.size).toBe(0); // another slot is another cache
  });

  describe("a cache that never answers", () => {
    const never = <T>(): Promise<T> => new Promise<T>(() => undefined);
    it("an open or a match that never settles goes to the network after 3 s", async () => {
      vi.useFakeTimers();
      try {
        const sha = await sha256Hex(bytes);
        for (const broken of ["open", "match"] as const) {
          const { caches, fetch, d } = deps();
          if (broken === "open") caches.open = never;
          else (await caches.open(MODEL_CACHE)).match = never;
          const got = cachedFetch(URL_A, sha, d, () => undefined);
          await vi.advanceTimersByTimeAsync(CACHE_LIMIT_MS);
          expect(await got).toEqual(bytes);
          expect(fetch).toHaveBeenCalledTimes(1);
        }
      } finally {
        vi.useRealTimers();
      }
    });

    it("a cached body with no new part for 3 s counts as no cache: the network gives the file", async () => {
      vi.useFakeTimers();
      try {
        const sha = await sha256Hex(bytes);
        const { caches, fetch, d } = deps();
        (await caches.open(MODEL_CACHE)).match = () => Promise.resolve(new Response(new ReadableStream({ start: (c) => { c.enqueue(bytes.slice(0, 10)); } })));
        const got = cachedFetch(URL_A, sha, d, () => undefined);
        await vi.advanceTimersByTimeAsync(CACHE_LIMIT_MS);
        expect(await got).toEqual(bytes);
        expect(fetch).toHaveBeenCalledTimes(1);
      } finally {
        vi.useRealTimers();
      }
    });

    it("the write waits for the later queue, and a write that never settles holds up nothing", async () => {
      const sha = await sha256Hex(bytes);
      const held: Array<() => Promise<void>> = [];
      const { caches, d } = deps({ later: (job) => { held.push(job); } });
      (await caches.open(MODEL_CACHE)).put = never;
      expect(await cachedFetch(URL_A, sha, d, () => undefined)).toEqual(bytes); // resolved before any write
      expect(held).toHaveLength(1);
    });
  });
});
