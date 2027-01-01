import type { KokoroEngine } from "./kokoro.types.js";
import type { VoiceRuntime } from "./runtime.types.js";

/** kokoroRuntime() result -> the page-wide Kokoro engine. Written by the "/kokoro" entry, read by agentVoice(). */
export const kokoroLinks = new WeakMap<VoiceRuntime, (modelUrl: string, wasmUrl: string) => KokoroEngine>();

/** The Kokoro engine of the first Kokoro runtime in `runtimes`, or null when there is none. */
export function kokoroOf(
  runtimes: readonly VoiceRuntime[] | undefined,
): ((modelUrl: string, wasmUrl: string) => KokoroEngine) | null {
  for (const r of runtimes ?? []) {
    const engine = kokoroLinks.get(r);
    if (engine) return engine;
  }
  return null;
}
