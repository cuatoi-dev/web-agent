// The page-wide speech queue. `speechSynthesis` is one engine per page, so
// two `say` calls anywhere on the page speak one after the other.

let tail: Promise<void> = Promise.resolve();

/** Wait for every earlier speaker, then return the function that releases the
 *  queue for the next caller. Every caller must call it in a `finally`. */
export function enterSpeechQueue(): Promise<() => void> {
  const prev = tail;
  let release!: () => void;
  const gate = new Promise<void>((resolve) => {
    release = resolve;
  });
  tail = prev.then(() => gate);
  return prev.then(() => release);
}

/** Test-only: forget any queue state left behind by a test. Not exported from index.ts. */
export function resetSpeechQueue(): void {
  tail = Promise.resolve();
}
