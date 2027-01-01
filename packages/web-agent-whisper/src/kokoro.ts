import { pageKokoro } from "./kokoro-engine.js";
import { createKokoroRuntime } from "./kokoro-voice.js";
import type { VoiceRuntime } from "./runtime.types.js";

export type { VoiceContext, VoiceEngine, VoiceModel, VoiceRuntime } from "./runtime.types.js";

/**
 * The Kokoro voice for `agentVoice({ runtimes: [kokoroRuntime()] })`. It needs the package `kokoro-js`
 * (`npm install kokoro-js@1.2.1`). The `kokoro` option of agentVoice() sets its folders and voice.
 */
export function kokoroRuntime(): VoiceRuntime {
  return createKokoroRuntime(pageKokoro);
}
