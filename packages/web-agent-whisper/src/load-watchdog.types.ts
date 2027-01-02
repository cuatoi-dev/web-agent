/** The timers and the page visibility. A fake in the tests. */
export interface LoadClock {
  setTimeout(fn: () => void, ms: number): unknown;
  clearTimeout(id: unknown): void;
  /** true while the page is visible. */
  visible(): boolean;
  /** Calls `fn` at each visibility change. Returns the unsubscribe. */
  onVisibility(fn: () => void): () => void;
}

/** One try of a load, in its own worker. */
export interface LoadTry {
  /** Resolves on "ready"; rejects on a load error. An error with `stall: true` counts as the limit. */
  done: Promise<void>;
  /** Ends the worker of this try. Its late messages must be ignored. */
  end(): void;
  /** Tells the worker that the page is visible or hidden (its fetch limit pauses while hidden). */
  visibility(visible: boolean): void;
}

export interface WatchedLoad {
  promise: Promise<void>;
  /** Ends the current try and rejects with `reason`. No new try starts. */
  cancel(reason: string): void;
}

export interface StallClock {
  setTimeout(fn: () => void, ms: number): unknown;
  clearTimeout(id: unknown): void;
  now(): number;
}

export interface StallLimit {
  /** The page is visible or hidden. Hidden: every fetch timer stops; visible: each starts from 0 again. */
  setVisible(visible: boolean): void;
  /** Called at most every ALIVE_EVERY_MS while any fetch receives bytes. Set by the worker. */
  onBytes: (() => void) | null;
  /** true once a fetch was aborted by the limit. Read when the load fails, so the page can try again. */
  tripped(): boolean;
}

/** Hooks the worker shell gives the VAD handler for fetch limits. */
export interface VadHandlerHooks {
  stalled(): boolean;
  setVisible(visible: boolean): void;
}

/** Hooks the worker shell gives the Whisper handler for fetch limits and cache timeouts. */
export interface WorkerHandlerHooks {
  stalled(): boolean;
  setVisible(visible: boolean): void;
  sleep(ms: number): Promise<void>;
}
