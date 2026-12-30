import { overallPercent } from "./audio-utils.js";
import type { AsrPipeline, TransformersLib, WorkerRequest, WorkerResponse } from "./types.js";

/** Builds the worker's message handler. `loadLib` is the only seam to Transformers.js. */
export function createWorkerHandler(
  loadLib: () => Promise<TransformersLib>,
  post: (msg: WorkerResponse) => void,
): (msg: WorkerRequest) => Promise<void> {
  let asrPromise: Promise<AsrPipeline> | null = null;

  async function load(modelUrl: string, wasmUrl: string): Promise<AsrPipeline> {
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
    return pipeline("automatic-speech-recognition", "whisper-tiny.en", {
      device: "wasm",
      dtype: { encoder_model: "q8", decoder_model_merged: "q8" },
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
  }

  return async (msg) => {
    if (msg.type === "load") {
      if (!asrPromise) {
        asrPromise = load(msg.modelUrl, msg.wasmUrl);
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
      const out = await asr(msg.audio, { chunk_length_s: 30, stride_length_s: 5 }); // finding 7
      const text = Array.isArray(out) ? out.map((o) => o.text).join(" ") : out.text;
      post({ type: "result", id: msg.id, text });
    } catch (e) {
      post({ type: "error", kind: "infer", id: msg.id, message: String(e instanceof Error ? e.message : e) });
    }
  };
}
