import type { CacheLike, CachedFetchDeps, CacheSlot } from "./kokoro.types.js";

/** While bytes arrive, at most one progress report per this many milliseconds. */
export const PROGRESS_EVERY_MS = 250;

/** Lower-case hex sha256 of `bytes`. */
export async function sha256Hex(bytes: Uint8Array<ArrayBuffer>): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-256", bytes);
  return Array.from(new Uint8Array(digest), (b) => b.toString(16).padStart(2, "0")).join("");
}

function fileName(url: string): string {
  return url.slice(url.lastIndexOf("/") + 1);
}

async function openCache(deps: CachedFetchDeps, name: string): Promise<CacheLike | null> {
  if (!deps.caches) return null;
  try {
    return await deps.caches.open(name);
  } catch {
    return null; // a private window or a blocked storage: go on without the cache
  }
}

/** Reads the whole body. Reports the bytes so far at most every PROGRESS_EVERY_MS, and once at the end. */
async function readAll(
  body: ReadableStream<Uint8Array>,
  total: number,
  deps: CachedFetchDeps,
  onBytes: (loaded: number, total: number) => void,
): Promise<Uint8Array<ArrayBuffer>> {
  const reader = body.getReader();
  let fixed: Uint8Array<ArrayBuffer> | null = total > 0 ? new Uint8Array(total) : null;
  const parts: Uint8Array[] = [];
  let loaded = 0;
  let reportedAt = -Infinity;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    if (fixed && loaded + value.length <= total) {
      fixed.set(value, loaded);
    } else {
      if (fixed) {
        parts.push(fixed.slice(0, loaded)); // the server sent more than Content-Length
        fixed = null;
      }
      parts.push(value);
    }
    loaded += value.length;
    const now = deps.now();
    if (now - reportedAt >= PROGRESS_EVERY_MS) {
      reportedAt = now;
      onBytes(loaded, total);
    }
  }
  onBytes(loaded, loaded); // the last byte
  if (fixed) return loaded === total ? fixed : fixed.slice(0, loaded);
  const out = new Uint8Array(loaded);
  let at = 0;
  for (const p of parts) {
    out.set(p, at);
    at += p.length;
  }
  return out;
}

/**
 * Deletes the entries this one replaces, then stores it: every other entry, or with `perFile` only the older
 * copies of the same address. A failure (private window, no space) is ignored.
 */
async function store(
  cache: CacheLike, url: string, key: string, bytes: Uint8Array<ArrayBuffer>, perFile: boolean,
): Promise<void> {
  try {
    for (const old of await cache.keys()) {
      if (old.url !== key && (!perFile || old.url.startsWith(`${url}?v=`))) await cache.delete(old);
    }
    await cache.put(key, new Response(bytes, { headers: { "Content-Type": "application/octet-stream" } }));
  } catch {
    // go on without the cache, no error (plan)
  }
}

/**
 * A model file, from the browser cache `slot.name` or from our own server. The key is
 * `url + "?v=" + sha256`, so a new sha256 in models.json loads the new file. A download is checked
 * against `sha256` (when crypto.subtle exists) before it is stored; a damaged file is never stored.
 */
export async function cachedFetch(
  url: string,
  sha256: string,
  deps: CachedFetchDeps,
  onBytes: (loaded: number, total: number) => void,
  slot: CacheSlot,
): Promise<Uint8Array<ArrayBuffer>> {
  const key = `${url}?v=${sha256}`;
  const cache = await openCache(deps, slot.name);
  if (cache) {
    const hit = await cache.match(key).catch(() => undefined);
    if (hit) {
      const bytes = new Uint8Array(await hit.arrayBuffer());
      onBytes(bytes.length, bytes.length); // 0 bytes from the network
      return bytes;
    }
  }
  // no-store: a host's long max-age must not hand back an old file for the same address,
  // and the browser keeps no second 326 MB copy on disk.
  const res = await deps.fetch(url, { cache: "no-store" });
  if (!res.ok || !res.body) throw new Error(`${fileName(url)}: HTTP ${res.status}`);
  const total = Number(res.headers.get("content-length") ?? "") || 0;
  const bytes = await readAll(res.body, total, deps, onBytes);
  if (deps.digest) {
    const actual = await deps.digest(bytes);
    if (actual !== sha256) throw new Error(`${fileName(url)} is damaged: its sha256 is ${actual}, not ${sha256}`);
  }
  if (cache) await store(cache, url, key, bytes, slot.perFile);
  return bytes;
}
