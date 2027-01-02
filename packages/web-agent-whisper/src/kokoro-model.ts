import type {
  CachedFetchDeps, CacheSlot, KokoroEntry, KokoroLibs, KokoroModelFn, KokoroModelInputs, KokoroOrtSession, KokoroTtsLike,
} from "./kokoro.types.js";
import { cachedFetch, deferredCache } from "./cached-fetch.js";

/** The browser cache of the Kokoro model. It holds at most one model. */
export const KOKORO_CACHE: CacheSlot = { name: "web-agent-whisper-kokoro", perFile: false };

/**
 * kokoro-js 1.2.1 truncates the tokens at 512 without a message. We split earlier, at 320, so that
 * one run stays within the 120 s limit (about 20 s of speech even on one thread). 250 characters of
 * English have at most about 280 ids, so a normal piece still runs once.
 */
export const MAX_INPUT_IDS = 320;

/** The model function refuses a piece with MAX_INPUT_IDS ids or more; the worker then splits the piece. */
export class TooLongError extends Error {
  constructor(ids: number) {
    super(`piece has ${ids} tokens; the model takes fewer than ${MAX_INPUT_IDS}`);
    this.name = "TooLongError";
  }
}

/** The ORT build that every worker of this package uses (never jsep, never asyncify). */
export function wasmPaths(wasmUrl: string): { mjs: string; wasm: string } {
  return { mjs: `${wasmUrl}ort-wasm-simd-threaded.mjs`, wasm: `${wasmUrl}ort-wasm-simd-threaded.wasm` };
}

function pick(names: readonly string[], options: readonly string[]): string | undefined {
  return options.find((n) => names.includes(n));
}

/**
 * Wraps one ORT session as the model function kokoro-js calls. It accepts both model kinds:
 * inputs `tokens` or `input_ids`, output `audio` or `waveform`, and it needs `style` and `speed`.
 */
export async function createModelFn(session: KokoroOrtSession, Tensor: KokoroLibs["ort"]["Tensor"]): Promise<KokoroModelFn> {
  const idName = pick(session.inputNames, ["tokens", "input_ids"]);
  const outName = pick(session.outputNames, ["audio", "waveform"]);
  if (!idName || !outName || !session.inputNames.includes("style") || !session.inputNames.includes("speed")) {
    const names = `inputs ${session.inputNames.join(", ")}; outputs ${session.outputNames.join(", ")}`;
    await session.release().catch(() => undefined);
    throw new Error(`the Kokoro model has unknown inputs or outputs (${names})`);
  }
  return async (inputs: KokoroModelInputs) => {
    const ids = inputs.input_ids.dims[inputs.input_ids.dims.length - 1] ?? 0;
    if (ids >= MAX_INPUT_IDS) throw new TooLongError(ids); // never run the session on cut text
    // Transformers.js tensors are not the ORT tensors of this import; copy the fields over.
    const feed = (t: KokoroModelInputs["style"]) => new Tensor(t.type, t.data, t.dims);
    const out = await session.run({ [idName]: feed(inputs.input_ids), style: feed(inputs.style), speed: feed(inputs.speed) });
    return { waveform: out[outName] };
  };
}

/** Loads the tokenizer and the model file of `entry` from our own server, or from the browser cache. */
export async function loadKokoroModel(
  libs: KokoroLibs,
  entry: KokoroEntry,
  modelUrl: string,
  wasmUrl: string,
  deps: CachedFetchDeps,
  onBytes: (loaded: number, total: number) => void,
  onStart?: () => void,
): Promise<KokoroTtsLike> {
  const { transformers, ort, KokoroTTS } = libs;
  transformers.env.allowRemoteModels = false;
  transformers.env.allowLocalModels = true;
  transformers.env.localModelPath = modelUrl;
  transformers.env.useCustomCache = true;
  transformers.env.customCache = deferredCache(deps.caches, "transformers-cache", deps, (job) => deps.later(job));
  const wasm = transformers.env.backends.onnx.wasm;
  if (wasm) wasm.wasmPaths = wasmPaths(wasmUrl);
  ort.env.wasm.wasmPaths = wasmPaths(wasmUrl); // set explicitly on the shared ORT copy as well
  // No numThreads: ORT takes 4 threads with the isolation headers, 1 without.
  const tokenizer = await transformers.AutoTokenizer.from_pretrained(entry.dir);
  const bytes = await cachedFetch(`${modelUrl}${entry.dir}/${entry.file}`, entry.sha256, deps, onBytes, KOKORO_CACHE);
  onStart?.();
  const session = await ort.InferenceSession.create(bytes, {
    executionProviders: ["wasm"],
    graphOptimizationLevel: "all",
  });
  return new KokoroTTS(await createModelFn(session, ort.Tensor), tokenizer);
}
