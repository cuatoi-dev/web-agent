import type { SttRuntime } from "../runtime.types.js";
import { createTinyasrEngine, MAX_WORDS } from "./engine.js";

export type { RuntimeContext, SttEngine, SttModel, SttRuntime } from "../runtime.types.js";

/**
 * The TinyASR runtime for `whisperDictation({ runtimes: [tinyasrRuntime()] })`. It runs the models of
 * `models.json` with the runtime "tinyasr", one language per model, on one thread, in a worker.
 */
export function tinyasrRuntime(): SttRuntime {
  let warned = false;
  return {
    id: "tinyasr",
    createEngine(model, ctx) {
      if (ctx.words.length > MAX_WORDS && !warned) {
        warned = true;
        console.warn(
          `[web-agent-whisper] words: ${ctx.words.length} words given; TinyASR uses only the first ${MAX_WORDS}.`,
        );
      }
      return createTinyasrEngine(model, ctx);
    },
  };
}
