import type { AudioContextLike, AudioPlayer, AudioPlayerDeps, GainLike, PlayOutcome, PlayStart, StopReason } from "./kokoro.types.js";

/** `play` returns "blocked" when the audio context has not started after this long. */
export const RESUME_LIMIT_MS = 5000;
/** Time constant of a loudness change: 15 ms reaches the new level in about 70 ms, without a click. */
export const GAIN_RAMP_S = 0.015;

/** The loudness for a player: (percent/100)^2, so 50 % is -12 dB. */
export function gainOf(percent: number): number {
  const v = Math.min(100, Math.max(0, percent)) / 100;
  return v * v;
}

/** The page-wide player: one AudioContext, made at the first play and kept, and one
 *  GainNode between every sound and the loudspeaker. */
export function createAudioPlayer(deps: AudioPlayerDeps): AudioPlayer {
  let context: AudioContextLike | null | undefined;
  let gain: GainLike | null = null;
  let volume = 100;

  function started(stopped: Promise<StopReason>): Promise<PlayStart> {
    if (context === undefined) context = deps.createContext();
    const ctx = context;
    if (!ctx) return Promise.resolve({ kind: "context", context: null });
    if (gain === null) {
      // A new context starts at the loudness in force now.
      gain = ctx.createGain();
      gain.gain.value = gainOf(volume);
      gain.connect(ctx.destination);
    }
    if (ctx.state === "running") return Promise.resolve({ kind: "context", context: ctx });
    return new Promise<PlayStart>((resolve) => {
      let done = false;
      const finish = (s: PlayStart) => {
        if (done) return;
        done = true;
        deps.clearTimeout(timer);
        resolve(s);
      };
      const timer = deps.setTimeout(() => finish({ kind: "context", context: null }), RESUME_LIMIT_MS);
      ctx.resume().then(
        () => finish({ kind: "context", context: ctx.state === "running" ? ctx : null }),
        () => finish({ kind: "context", context: null }),
      );
      void stopped.then((reason) => finish({ kind: "stop", reason }));
    });
  }

  return {
    async play(samples, sampleRate, stopped): Promise<PlayOutcome> {
      if (samples.length === 0) return { kind: "end" };
      const start = await started(stopped);
      if (start.kind === "stop") return { kind: "stop", reason: start.reason };
      const ctx = start.context;
      if (!ctx) return { kind: "blocked" };
      const buffer = ctx.createBuffer(1, samples.length, sampleRate);
      buffer.copyToChannel(samples, 0);
      const source = ctx.createBufferSource();
      source.buffer = buffer;
      source.connect(gain ?? ctx.destination);
      return new Promise<PlayOutcome>((resolve) => {
        let done = false;
        source.onended = () => {
          if (done) return;
          done = true;
          resolve({ kind: "end" });
        };
        void stopped.then((reason) => {
          if (done) return;
          done = true;
          source.onended = null;
          source.stop(); // at once: the next microtask after the stop
          resolve({ kind: "stop", reason });
        });
        source.start();
      });
    },
    setVolume(percent: number): void {
      volume = percent;
      if (!context || !gain) return;
      const next = gainOf(percent);
      if (typeof gain.gain.setTargetAtTime === "function") {
        gain.gain.setTargetAtTime(next, context.currentTime, GAIN_RAMP_S);
      } else {
        gain.gain.value = next;
      }
    },
  };
}

/** The real player. A browser without AudioContext gets "blocked" from every play. */
let player: AudioPlayer | null = null;
export function pagePlayer(): AudioPlayer {
  player ??= createAudioPlayer({
    createContext: () =>
      typeof AudioContext === "undefined" ? null : (new AudioContext() as unknown as AudioContextLike),
    setTimeout: (fn, ms) => setTimeout(fn, ms),
    clearTimeout: (id) => clearTimeout(id),
  });
  return player;
}
