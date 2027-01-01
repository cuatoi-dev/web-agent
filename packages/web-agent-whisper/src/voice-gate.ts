import type { StopReason } from "./kokoro.types.js";
import type { ActiveSpeaker, SpeakerStopReason } from "./types.js";
import type { SpeechGate } from "./voice.types.js";

/** One `say` call's stop gate. It is the active speaker for its whole time. */
export function createSpeechGate(
  sessionId: string,
  signal: AbortSignal,
  setActive: (speaker: ActiveSpeaker | null) => void,
): SpeechGate {
  let done = false;
  let why: StopReason | undefined;
  const stopListeners = new Set<(reason: StopReason) => void>();
  let resolveStop: (reason: StopReason) => void = () => undefined;
  const stopped = new Promise<StopReason>((resolve) => {
    resolveStop = resolve;
  });
  const abort = new AbortController();
  const me: ActiveSpeaker = { sessionId, stop: (reason: SpeakerStopReason) => finish(reason) };

  function cleanup(): void {
    signal.removeEventListener("abort", onAbort);
    setActive(null);
  }

  function finish(reason: StopReason): void {
    if (done) return;
    done = true;
    why = reason;
    cleanup();
    for (const l of [...stopListeners]) l(reason);
    stopListeners.clear();
    abort.abort();
    resolveStop(reason);
  }

  function onAbort(): void {
    finish("abort");
  }

  setActive(me);
  signal.addEventListener("abort", onAbort, { once: true });
  if (signal.aborted) finish("abort");

  return {
    sessionId,
    signal: abort.signal,
    stopped,
    reason: () => why,
    stop: (reason) => finish(reason),
    close() {
      if (done) return;
      done = true;
      cleanup();
      stopListeners.clear();
      abort.abort();
    },
    onStop(listener) {
      if (done) {
        listener(why ?? "abort");
        return () => undefined;
      }
      stopListeners.add(listener);
      return () => {
        stopListeners.delete(listener);
      };
    },
  };
}
