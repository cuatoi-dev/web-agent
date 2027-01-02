import type { LoadClock, LoadTry, WatchedLoad } from "./load-watchdog.types.js";
export type { LoadClock, LoadTry, WatchedLoad };

/** A load try ends when the page is visible and no sign of life arrives for this long. */
export const LOAD_STALL_MS = 20_000;
/** How many tries one load gets: the first, and one more in a new worker. */
export const LOAD_TRIES = 2;

/** The real clock. Without a document (a test in Node) the page counts as visible. */
export const pageClock: LoadClock = {
  setTimeout: (fn, ms) => setTimeout(fn, ms),
  clearTimeout: (id) => clearTimeout(id as ReturnType<typeof setTimeout>),
  visible: () => typeof document === "undefined" || document.visibilityState !== "hidden",
  onVisibility(fn) {
    if (typeof document === "undefined") return () => undefined;
    document.addEventListener("visibilitychange", fn);
    return () => document.removeEventListener("visibilitychange", fn);
  },
};

/** A load error that means "no sign of life": the limit here, or a worker fetch without new bytes. */
export function stallError(message: string): Error {
  return Object.assign(new Error(message), { stall: true });
}

function isStall(e: unknown): boolean {
  return (e as { stall?: unknown } | null)?.stall === true;
}

/**
 * Runs one load with the watchdog. `start(alive)` begins a try; the try calls `alive()` at each sign of life
 * (more bytes, a new step). LOAD_STALL_MS without one while the page is visible, or a stall error of the
 * worker, ends the try and starts ONE new try. The second limit rejects with a stall error; any other error
 * rejects at once. A hidden page stops the timer; on return it starts again from 0.
 */
export function watchLoad(start: (alive: () => void) => LoadTry, clock: LoadClock = pageClock): WatchedLoad {
  let tries = 0;
  let current: LoadTry | null = null;
  let timer: unknown = null;
  let over = false;
  let resolveAll!: () => void;
  let rejectAll!: (e: Error) => void;
  const promise = new Promise<void>((res, rej) => {
    resolveAll = res;
    rejectAll = rej;
  });

  function clear(): void {
    if (timer !== null) clock.clearTimeout(timer);
    timer = null;
  }

  function arm(): void {
    clear();
    if (!over && clock.visible()) timer = clock.setTimeout(() => onLimit(`no sign of life for ${LOAD_STALL_MS / 1000} s`), LOAD_STALL_MS);
  }

  const unVisibility = clock.onVisibility(() => {
    if (over) return;
    const v = clock.visible();
    current?.visibility(v);
    arm(); // hidden: stopped; visible: from 0 again
  });

  function finish(e?: Error): void {
    if (over) return;
    over = true;
    clear();
    unVisibility();
    if (e) rejectAll(e);
    else resolveAll();
  }

  function onLimit(reason: string): void {
    if (over) return;
    const t = current;
    current = null;
    t?.end();
    if (tries >= LOAD_TRIES) finish(stallError(reason));
    else next();
  }

  function next(): void {
    tries += 1;
    const mine = tries;
    const t = start(() => {
      if (current === t && !over) arm();
    });
    current = t;
    if (!clock.visible()) t.visibility(false);
    arm();
    t.done.then(
      () => {
        if (current === t && tries === mine) finish();
      },
      (e: unknown) => {
        if (current !== t) return; // a try that was ended already
        if (isStall(e)) onLimit(e instanceof Error ? e.message : String(e));
        else {
          current = null;
          t.end();
          finish(e instanceof Error ? e : new Error(String(e)));
        }
      },
    );
  }

  next();
  return {
    promise,
    cancel(reason) {
      if (over) return;
      const t = current;
      current = null;
      t?.end();
      finish(new Error(reason));
    },
  };
}
