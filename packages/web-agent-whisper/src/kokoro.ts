import { pageKokoro } from "./kokoro-engine.js";
import { kokoroLinks } from "./kokoro-link.js";
import type { VoiceRuntime } from "./runtime.types.js";

export type { VoiceRuntime } from "./runtime.types.js";

/**
 * The Kokoro voice for `agentVoice({ runtimes: [kokoroRuntime()] })`. It needs the package `kokoro-js`
 * (`npm install kokoro-js@1.2.1`). The `kokoro` option of agentVoice() sets its folders and voice.
 */
export function kokoroRuntime(): VoiceRuntime {
  const runtime: VoiceRuntime = Object.freeze({ id: "kokoro" });
  kokoroLinks.set(runtime, pageKokoro);
  return runtime;
}
