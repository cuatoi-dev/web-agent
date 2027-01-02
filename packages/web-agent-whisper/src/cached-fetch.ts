import type { CacheLike, CachedFetchDeps, CacheSlot, CacheStorageLike } from "./kokoro.types.js";

/** While bytes arrive, at most one progress report per this many milliseconds. */
export const PROGRESS_EVERY_MS = 250;
/** A cache open or match that takes longer goes on without the cache. */
export const CACHE_LIMIT_MS = 3_000;

/** `p`, or `fallback` when `p` takes longer than CACHE_LIMIT_MS or fails. */
async function limited<T>(p: Promise<T>, fallback: T, deps: Pick<CachedFetchDeps, "sleep">): Promise<T> {
  return Promise.race([p.catch(() => fallback), deps.sleep(CACHE_LIMIT_MS).then(() => fallback)]);
}

/** A Cache for transformers' `env.customCache`: match with the 3 s limit, put after "ready". */
export function deferredCache(
  storage: CacheStorageLike | null,
  name: string,
  deps: Pick<CachedFetchDeps, "sleep">,
  later: (job: () => Promise<void>) => void,
): { match(key: string): Promise<Response | undefined>; put(key: string, res: Response): Promise<void> } {
  let opened: Promise<CacheLike | null> | null = null;
  const open = (): Promise<CacheLike | null> =>
    (opened ??= storage ? limited(storage.open(name), null, deps) : Promise.resolve(null));
  return {
    async match(key) {
      const c = await open();
      return c ? limited(c.match(key), undefined, deps) : undefined;
    },
    put(key, res) {
      later(async () => {
        const c = await open();
        if (c) await c.put(key, res);
      });
      return Promise.resolve();
    },
  };
}

/** A cached body with no new part for CACHE_LIMIT_MS: the entry counts as missing. */
class CacheStallError extends Error {}

/** The cache writes of one load. They run after "ready", one at a time; errors are ignored. */
export function createLaterQueue(): { add(job: () => Promise<void>): void; run(): Promise<void> } {
  const jobs: Array<() => Promise<void>> = [];
  return {
    add: (job) => {
      jobs.push(job);
    },
    async run() {
      for (const job of jobs.splice(0)) await job().catch(() => undefined);
    },
  };
}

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
  // a private window, a blocked storage, or a storage that never answers: go on without the cache
  return limited(deps.caches.open(name), null, deps);
}

/** Reads the whole body. Reports the bytes so far at most every PROGRESS_EVERY_MS, and once at the end. */
export async function readAll(
  body: ReadableStream<Uint8Array>,
  total: number,
  deps: Pick<CachedFetchDeps, "now" | "sleep">,
  onBytes: (loaded: number, total: number) => void,
  partLimitMs?: number,
): Promise<Uint8Array<ArrayBuffer>> {
  const reader = body.getReader();
  // with partLimitMs: a part that does not come in time cancels the body and rejects with CacheStallError
  const next = (): Promise<ReadableStreamReadResult<Uint8Array>> => partLimitMs === undefined
    ? reader.read()
    : Promise.race([
        reader.read(),
        deps.sleep(partLimitMs).then((): never => {
          throw new CacheStallError();
        }),
      ]).catch((e: unknown) => {
        if (e instanceof CacheStallError) void reader.cancel().catch(() => undefined); // after the race is lost
        throw e;
      });
  let fixed: Uint8Array<ArrayBuffer> | null = total > 0 ? new Uint8Array(total) : null;
  const parts: Uint8Array[] = [];
  let loaded = 0;
  let reportedAt = -Infinity;
  for (;;) {
    const { done, value } = await next();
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
    const hit = await limited(cache.match(key), undefined, deps);
    if (hit?.body) {
      const total = Number(hit.headers.get("content-length") ?? "") || 0;
      try {
        return await readAll(hit.body, total, deps, onBytes, CACHE_LIMIT_MS); // each part is a sign of life
      } catch (e) {
        if (!(e instanceof CacheStallError)) throw e;
        onBytes(0, 0); // a cached body that stops: the network, as without a cache (the percent starts again)
      }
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
  if (cache) deps.later(() => store(cache, url, key, bytes, slot.perFile)); // after "ready": never holds up the start
  return bytes;
}
