import { overallPercent } from "./audio-utils.js";
import { buildCurrencyBadWords } from "./currency.js";
import type {
  AsrCallOptions, AsrPipeline, ModelsManifest, TransformersLib, WhisperDtype, WorkerRequest, WorkerResponse,
} from "./types.js";

const VALID_DTYPES = new Set<string>(["fp32", "fp16", "q8", "int8", "uint8", "q4", "q4f16"]);

export function parseModelsManifest(raw: unknown): ModelsManifest | null {
  if (!raw || typeof raw !== "object") return null;
  const r = raw as {
    version?: unknown;
    whisper?: { dir?: unknown; dtype?: unknown; multilingual?: unknown };
    vad?: { file?: unknown };
  };
  if (r.version !== 1) return null;
  const w = r.whisper;
  if (!w || typeof w.dir !== "string" || w.dir.length === 0) return null;
  if (w.dir.startsWith("/") || w.dir.split("/").includes("..")) return null;
  if (typeof w.dtype !== "string" || !VALID_DTYPES.has(w.dtype)) return null;
  if (typeof w.multilingual !== "boolean") return null;
  if (!r.vad || typeof r.vad.file !== "string" || r.vad.file.length === 0) return null;
  return {
    version: 1,
    whisper: { dir: w.dir, dtype: w.dtype as WhisperDtype, multilingual: w.multilingual },
    vad: { file: r.vad.file },
  };
}

/** Builds the worker's message handler. `loadLib` is the only seam to Transformers.js. */
export function createWorkerHandler(
  loadLib: () => Promise<TransformersLib>,
  post: (msg: WorkerResponse) => void,
  fetchFn: typeof fetch = globalThis.fetch,
): (msg: WorkerRequest) => Promise<void> {
  let asrPromise: Promise<AsrPipeline> | null = null;
  let badWords: number[][] = [];
  let meta: ModelsManifest | null = null;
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

  async function readManifest(modelUrl: string): Promise<ModelsManifest> {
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
    if (!parsed) throw manifestError();
    return parsed;
  }

  async function load(modelUrl: string, wasmUrl: string, language?: string): Promise<AsrPipeline> {
    const parsed = await readManifest(modelUrl);
    meta = parsed;
    requestedLanguage = language;
    if (!parsed.whisper.multilingual && language && !/^(en|english)([-_]|$)/i.test(language.trim())) {
      if (!warnedLanguage) {
        warnedLanguage = true;
        console.warn(
          `[web-agent-whisper] language "${language}" ignored for English-only model "${parsed.whisper.dir}"`,
        );
      }
    }
    const { pipeline, env } = await loadLib();
    env.allowRemoteModels = false; // never the Hugging Face Hub
    env.allowLocalModels = true; // refine finding 1
    env.localModelPath = modelUrl;
    (env as { useWasmCache?: boolean }).useWasmCache = false; // idea req 2; no-op on 3.8.1 (finding 2)
    const wasm = env.backends.onnx.wasm;
    if (wasm) {
      // the plain ort-wasm-simd-threaded build, never jsep/asyncify (idea req 2)
      wasm.wasmPaths = {
        mjs: wasmUrl + "ort-wasm-simd-threaded.mjs",
        wasm: wasmUrl + "ort-wasm-simd-threaded.wasm",
      };
    }
    const files = new Map<string, { loaded: number; total: number }>();
    let lastPct = -1;
    const asr = await pipeline("automatic-speech-recognition", parsed.whisper.dir, {
      device: "wasm",
      dtype: { encoder_model: parsed.whisper.dtype, decoder_model_merged: parsed.whisper.dtype },
      progress_callback: (p) => {
        if (p.status !== "progress" || !p.file) return;
        files.set(p.file, { loaded: p.loaded ?? 0, total: p.total ?? 0 });
        const pct = overallPercent(files);
        if (pct !== lastPct) {
          lastPct = pct;
          post({ type: "progress", pct });
        }
      },
    });
    badWords = buildCurrencyBadWords(asr.tokenizer);
    return asr;
  }

  return async (msg) => {
    if (msg.type === "load") {
      if (!asrPromise) {
        meta = null;
        asrPromise = load(msg.modelUrl, msg.wasmUrl, msg.language);
        asrPromise.then(
          () => post({ type: "ready" }),
          (e: unknown) => {
            asrPromise = null; // a later "load" retries (Retry, criterion 8)
            post({ type: "error", kind: "load", message: String(e instanceof Error ? e.message : e) });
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
      asr = await asrPromise;
    } catch (e) {
      post({ type: "error", kind: "load", id: msg.id, message: String(e instanceof Error ? e.message : e) });
      return;
    }
    try {
      const opts: AsrCallOptions = { chunk_length_s: 30, stride_length_s: 5, bad_words_ids: badWords };
      if (meta?.whisper.multilingual) {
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
