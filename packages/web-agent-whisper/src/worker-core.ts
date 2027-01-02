import { overallPercent } from "./audio-utils.js";
import { createLaterQueue, deferredCache } from "./cached-fetch.js";
import { buildCurrencyBadWords } from "./currency.js";
import type { WorkerHandlerHooks } from "./load-watchdog.types.js";
export type { WorkerHandlerHooks };
import { parseModelsManifest } from "./models-manifest.js";
import type { WhisperModelSpec } from "./models-manifest.types.js";
import type { AsrCallOptions, AsrPipeline, TransformersLib, WorkerRequest, WorkerResponse } from "./types.js";

const DEFAULT_HOOKS: WorkerHandlerHooks = {
  stalled: () => false,
  setVisible: () => undefined,
  sleep: (ms) => new Promise((resolve) => setTimeout(resolve, ms)),
};

function globalCaches(): CacheStorage | null {
  return typeof caches === "undefined" ? null : caches;
}

/** Builds the worker's message handler. `loadLib` is the only seam to Transformers.js. */
export function createWorkerHandler(
  loadLib: () => Promise<TransformersLib>,
  post: (msg: WorkerResponse) => void,
  fetchFn: typeof fetch = globalThis.fetch,
  hooks: WorkerHandlerHooks = DEFAULT_HOOKS,
): (msg: WorkerRequest) => Promise<void> {
  let asrPromise: Promise<{ asr: AsrPipeline; writes: ReturnType<typeof createLaterQueue> }> | null = null;
  let badWords: number[][] = [];
  let meta: WhisperModelSpec | null = null;
  let requestedLanguage: string | undefined;
  let warnedLanguage = false;
  let loggedManifestError = false;

  function manifestError(): Error {
    if (!loggedManifestError) {
      loggedManifestError = true;
      console.error(
        "[web-agent-whisper] models.json is missing or invalid; run web-agent-whisper copy-assets to generate it.",
      );
    }
    return new Error("models.json is missing or invalid; run web-agent-whisper copy-assets");
  }

  async function readManifest(modelUrl: string): Promise<WhisperModelSpec> {
    let res: Response;
    try {
      res = await fetchFn(`${modelUrl}models.json`, { cache: "no-store" });
    } catch {
      throw manifestError();
    }
    if (!res.ok) throw manifestError();
    let raw: unknown;
    try {
      raw = await res.json();
    } catch {
      throw manifestError();
    }
    const parsed = parseModelsManifest(raw);
    if (!parsed?.whisper) throw manifestError();
    return parsed.whisper;
  }

  async function load(
    modelUrl: string, wasmUrl: string, language?: string, model?: WhisperModelSpec,
  ): Promise<{ asr: AsrPipeline; writes: ReturnType<typeof createLaterQueue> }> {
    const whisper = model ?? await readManifest(modelUrl); // the page has read models.json already when it names the model
    meta = whisper;
    requestedLanguage = language;
    if (!whisper.multilingual && language && !/^(en|english)([-_]|$)/i.test(language.trim())) {
      if (!warnedLanguage) {
        warnedLanguage = true;
        console.warn(
          `[web-agent-whisper] language "${language}" ignored for English-only model "${whisper.dir}"`,
        );
      }
    }
    const { pipeline, env } = await loadLib();
    const writes = createLaterQueue();
    env.allowRemoteModels = false; // never the Hugging Face Hub
    env.allowLocalModels = true; // the models come from our own server
    env.localModelPath = modelUrl;
    env.useCustomCache = true; // the browser cache, with the 3 s limit, and writes after "ready"
    env.customCache = deferredCache(globalCaches(), "transformers-cache", hooks, (job) => writes.add(job));
    (env as { useWasmCache?: boolean }).useWasmCache = false; // keep the wasm out of the browser cache; no-op on 3.8.1
    const wasm = env.backends.onnx.wasm;
    if (wasm) {
      // the plain ort-wasm-simd-threaded build, never jsep/asyncify
      wasm.wasmPaths = {
        mjs: wasmUrl + "ort-wasm-simd-threaded.mjs",
        wasm: wasmUrl + "ort-wasm-simd-threaded.wasm",
      };
    }
    const files = new Map<string, { loaded: number; total: number }>();
    let lastPct = -1;
    const asr = await pipeline("automatic-speech-recognition", whisper.dir, {
      device: "wasm",
      dtype: { encoder_model: whisper.dtype, decoder_model_merged: whisper.dtype },
      progress_callback: (p) => {
        if (p.status === "progress" && p.file) {
          files.set(p.file, { loaded: p.loaded ?? 0, total: p.total ?? 0 });
          lastPct = Math.max(lastPct < 0 ? 0 : lastPct, overallPercent(files));
          post({ type: "progress", pct: lastPct }); // every report is a sign of life
        } else if (
          p.status === "done"
          && files.size > 0
          && [...files.values()].every((f) => f.total > 0 && f.loaded >= f.total)
        ) {
          post({ type: "step", step: "start" }); // every file is here: the sessions start
        } else {
          post({ type: "alive" }); // initiate, download, done of one file
        }
      },
    });
    badWords = buildCurrencyBadWords(asr.tokenizer);
    return { asr, writes };
  }

  return async (msg) => {
    if (msg.type === "visible") {
      hooks.setVisible(msg.visible);
      return;
    }
    if (msg.type === "load") {
      if (!asrPromise) {
        meta = null;
        asrPromise = load(msg.modelUrl, msg.wasmUrl, msg.language, msg.model);
        asrPromise.then(
          ({ writes }) => {
            post({ type: "ready" });
            void writes.run();
          },
          (e: unknown) => {
            asrPromise = null; // a later "load" retries (Retry, criterion 8)
            post({
              type: "error",
              kind: "load",
              message: String(e instanceof Error ? e.message : e),
              ...(hooks.stalled() ? { stall: true } : {}),
            });
          },
        );
      } else {
        asrPromise.then(() => post({ type: "ready" }), () => undefined);
      }
      return;
    }
    // msg.type === "transcribe"
    if (!asrPromise) {
      post({ type: "error", kind: "load", id: msg.id, message: "model not loaded" });
      return;
    }
    let asr: AsrPipeline;
    try {
      asr = (await asrPromise).asr;
    } catch (e) {
      post({
        type: "error",
        kind: "load",
        id: msg.id,
        message: String(e instanceof Error ? e.message : e),
        ...(hooks.stalled() ? { stall: true } : {}),
      });
      return;
    }
    try {
      const opts: AsrCallOptions = { chunk_length_s: 30, stride_length_s: 5, bad_words_ids: badWords };
      if (meta?.multilingual) {
        opts.language = requestedLanguage ?? "en";
        opts.task = "transcribe";
      }
      const out = await asr(msg.audio, opts);
      const text = Array.isArray(out) ? out.map((o) => o.text).join(" ") : out.text;
      post({ type: "result", id: msg.id, text });
    } catch (e) {
      post({ type: "error", kind: "infer", id: msg.id, message: String(e instanceof Error ? e.message : e) });
    }
  };
}
