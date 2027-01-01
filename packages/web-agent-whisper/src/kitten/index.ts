import type { VoiceRuntime } from "../runtime.types.js";
import { createKittenEngine } from "./engine.js";

export type { VoiceContext, VoiceEngine, VoiceModel, VoiceRuntime } from "../runtime.types.js";

/**
 * The Kitten TTS 2 runtime for `agentVoice({ runtimes: [kittenRuntime()] })`. It speaks English and
 * needs the package `kokoro-js` (`npm install kokoro-js@1.2.1`), as Kokoro does. The `voices` option
 * chooses a speaker, for example `{ "kitten-nano-en": { speaker: "danny" } }`; the default is "serena".
 */
export function kittenRuntime(): VoiceRuntime {
  return {
    id: "kitten",
    createVoice(model, ctx) {
      return createKittenEngine(model, ctx);
    },
  };
}
