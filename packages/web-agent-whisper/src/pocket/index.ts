import type { VoiceRuntime } from "../runtime.types.js";
import { createPocketEngine } from "./engine.js";

export type { VoiceContext, VoiceEngine, VoiceModel, VoiceRuntime } from "../runtime.types.js";

/**
 * The Pocket Voices runtime for `agentVoice({ runtimes: [pocketRuntime()] })`. It speaks Vietnamese
 * (`pocket-vi`, v0.2.3) and Mandarin Chinese (`pocket-zh`), about 14 MB per language, with no extra npm
 * package. The `voices` option chooses a speaker, for example `{ "pocket-vi": { speaker: "male" } }`
 * (default `"female"`) or `{ "pocket-zh": { speaker: "male-1" } }` (default `"female-2"`).
 */
export function pocketRuntime(): VoiceRuntime {
  return {
    id: "pocket",
    createVoice(model, ctx) {
      return createPocketEngine(model, ctx);
    },
  };
}
