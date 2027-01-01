import type { KokoroEngine, KokoroEngines } from "./kokoro.types.js";
import type { VoiceContext, VoiceEngine, VoiceModel, VoiceRuntime } from "./runtime.types.js";

/**
 * How many voices on the page hold each Kokoro engine. The engine is page-wide per folder pair, so
 * `dispose()` of one voice ends it only when no other voice still holds it.
 */
const holders = new WeakMap<KokoroEngine, number>();

/** The Kokoro VoiceEngine over the page-wide engine of its two folders. */
export function createKokoroVoice(model: VoiceModel, ctx: VoiceContext, engines: KokoroEngines): VoiceEngine {
  const engine = engines(ctx.modelUrl, ctx.wasmUrl);
  holders.set(engine, (holders.get(engine) ?? 0) + 1);
  let held = true;
  let voiceName: string | null = null;
  let warned = false;

  function pickVoice(): string {
    const list = engine.voices();
    const wanted = ctx.speaker;
    if (wanted && list.includes(wanted)) return wanted;
    if (wanted && !warned) {
      warned = true;
      console.warn(`[web-agent-whisper] Kokoro voice "${wanted}" is not in models.json; using "${list[0]}".`);
    }
    return list[0];
  }

  return {
    load(onPercent) {
      engine.ensureLoading();
      return new Promise<void>((resolve, reject) => {
        const unsubscribe = engine.subscribe(() => onPercent(engine.percent()));
        onPercent(engine.percent());
        void engine.whenSettled().then((state) => {
          unsubscribe();
          if (state === "ready") {
            voiceName = pickVoice();
            onPercent(100);
            resolve();
          } else {
            reject(new Error(engine.reason() ?? "the Kokoro model could not load"));
          }
        });
      });
    },
    make(sentence, { speed, signal }) {
      const voice = voiceName ?? pickVoice();
      const job = engine.make(sentence, voice, speed);
      return new Promise((resolve, reject) => {
        void job.result.then(resolve, reject);
        if (signal.aborted) {
          job.cancel();
          reject(new Error("aborted"));
          return;
        }
        signal.addEventListener("abort", () => {
          job.cancel();
          reject(new Error("aborted"));
        }, { once: true });
      });
    },
    dispose() {
      if (!held) return;
      held = false;
      const left = (holders.get(engine) ?? 1) - 1;
      if (left > 0) {
        holders.set(engine, left); // another voice on the page shares it
        return;
      }
      holders.delete(engine);
      engine.dispose();
    },
  };
}

/** The Kokoro runtime with a given page-wide engine map; tests pass one with fake workers. */
export function createKokoroRuntime(engines: KokoroEngines): VoiceRuntime {
  return {
    id: "kokoro",
    createVoice(model, ctx) {
      return createKokoroVoice(model, ctx, engines);
    },
  };
}
