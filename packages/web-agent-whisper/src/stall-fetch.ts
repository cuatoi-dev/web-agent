import type { StallClock, StallLimit } from "./load-watchdog.types.js";
export type { StallClock, StallLimit };

/** A worker fetch is aborted when no new bytes (or no answer) arrive for this long, while the page is visible. */
export const FETCH_STALL_MS = 20_000;
/** At most one "bytes" sign of life per this many milliseconds. */
export const ALIVE_EVERY_MS = 1_000;

function fileName(input: RequestInfo | URL): string {
  const raw = typeof input === "string" ? input : input instanceof URL ? input.href : input.url;
  const clean = raw.split("?")[0] ?? raw;
  return clean.slice(clean.lastIndexOf("/") + 1);
}

const realClock: StallClock = {
  setTimeout: (fn, ms) => setTimeout(fn, ms),
  clearTimeout: (id) => clearTimeout(id as ReturnType<typeof setTimeout>),
  now: () => Date.now(),
};

/**
 * Wraps `scope.fetch` (the guarded one: install after the fetch guard). Every request gets its own
 * AbortController; it is aborted when the answer or the next bytes do not come for FETCH_STALL_MS.
 */
export function installStallLimit(scope: { fetch: typeof fetch }, clock: StallClock = realClock): StallLimit {
  const inner = scope.fetch;
  let visible = true;
  let wasTripped = false;
  let aliveAt = -Infinity;
  const live = new Set<{ arm(): void; pause(): void }>();
  const limit: StallLimit = {
    onBytes: null,
    tripped: () => wasTripped,
    setVisible(v) {
      visible = v;
      for (const w of live) {
        if (v) w.arm();
        else w.pause();
      }
    },
  };

  function alive(): void {
    const now = clock.now();
    if (now - aliveAt < ALIVE_EVERY_MS) return;
    aliveAt = now;
    limit.onBytes?.();
  }

  scope.fetch = (input, init) => {
    const ctrl = new AbortController();
    const outer = init?.signal;
    if (outer) {
      if (outer.aborted) ctrl.abort(outer.reason);
      else outer.addEventListener("abort", () => ctrl.abort(outer.reason), { once: true });
    }
    let timer: unknown = null;
    let failBody: ((e: unknown) => void) | null = null; // errors the body at once, also when the inner body ignores the abort
    const clear = (): void => {
      if (timer !== null) clock.clearTimeout(timer);
      timer = null;
    };
    const watch = {
      arm(): void {
        clear();
        if (!visible) return;
        timer = clock.setTimeout(() => {
          wasTripped = true;
          stop();
          const e = Object.assign(new Error(`${fileName(input)}: no data for ${FETCH_STALL_MS / 1000} s`), { stall: true });
          ctrl.abort(e);
          failBody?.(e);
        }, FETCH_STALL_MS);
      },
      pause: clear,
    };
    const stop = (): void => {
      clear();
      live.delete(watch);
    };
    live.add(watch);
    watch.arm();
    const reason = (e: unknown): unknown => (ctrl.signal.aborted ? ctrl.signal.reason : e);
    return inner(input, { ...init, signal: ctrl.signal }).then(
      (res) => {
        if (!res.body) {
          stop();
          return res;
        }
        stop(); // the answer is here: from now on the limit counts only while a read() waits
        const reader = res.body.getReader();
        const body = new ReadableStream<Uint8Array>({
          async pull(c) {
            failBody = (e) => {
              c.error(e);
              void reader.cancel(e).catch(() => undefined);
            };
            live.add(watch);
            watch.arm();
            try {
              const { done, value } = await reader.read();
              failBody = null;
              stop(); // nobody waits now: a slow reader or an unread body is never a stall
              if (done) {
                c.close();
                return;
              }
              alive();
              c.enqueue(value);
            } catch (e) {
              stop();
              if (failBody) c.error(reason(e));
              failBody = null;
            }
          },
          cancel(why) {
            stop();
            return reader.cancel(why);
          },
        }, { highWaterMark: 0 }); // read only when the caller reads: the limit never counts for a slow caller
        // status, statusText and headers (Content-Type for instantiateStreaming, Content-Length for the percent)
        return new Response(body, { status: res.status, statusText: res.statusText, headers: res.headers });
      },
      (e: unknown) => {
        stop();
        throw reason(e);
      },
    );
  };
  return limit;
}
