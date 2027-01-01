import { describe, expect, it, vi } from "vitest";
import { cachedFetch as cachedFetchInto, sha256Hex } from "./cached-fetch.js";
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
  return { caches, fetch, d: { fetch, caches, digest: sha256Hex, now: () => (t += 300), ...over } };
}

describe("cachedFetch", () => {
  it("C1 downloads with no-store, checks the hash and stores under url?v=sha", async () => {
    const sha = await sha256Hex(bytes);
    const { caches, fetch, d } = deps();
    const onBytes = vi.fn();
    expect(await cachedFetch(URL_A, sha, d, onBytes)).toEqual(bytes);
    expect(fetch).toHaveBeenCalledWith(URL_A, { cache: "no-store" });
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
    const { caches, fetch, d } = deps();
    await cachedFetch(URL_A, sha, d, () => undefined);
    const other = new Uint8Array(500).fill(7);
    fetch.mockImplementation(() => Promise.resolve(streamResponse(other)));
    const sha2 = await sha256Hex(other);
    await cachedFetch(URL_A, sha2, d, () => undefined);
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
    const { caches, fetch, d } = deps();
    await cachedFetchInto(URL_A, sha, d, () => undefined, slot);
    await cachedFetchInto(URL_B, sha, d, () => undefined, slot);
    const other = new Uint8Array(500).fill(7);
    fetch.mockImplementation(() => Promise.resolve(streamResponse(other)));
    const sha2 = await sha256Hex(other);
    await cachedFetchInto(URL_A, sha2, d, () => undefined, slot);
    expect([...(await caches.open("per-file")).entries.keys()].sort()).toEqual([`${URL_A}?v=${sha2}`, `${URL_B}?v=${sha}`]);
    expect((await caches.open(MODEL_CACHE)).entries.size).toBe(0); // another slot is another cache
  });
});
