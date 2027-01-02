import { applyGain, overallPercent } from "../audio-utils.js";
import { cachedFetch, createLaterQueue, deferredCache } from "../cached-fetch.js";
import { wasmPaths } from "../kokoro-model.js";
import type { CacheSlot, KokoroTensorLike } from "../kokoro.types.js";
import type {
  KittenModelFn, KittenRequest, KittenTokenizerFn, KittenTtsLike, KittenWorkerDeps,
} from "./kitten.types.js";
import { readVoicesNpz } from "./npz.js";
import { kittenSymbols } from "./text.js";

/** The browser cache of the Kitten files. It keeps one copy of each file. */
export const KITTEN_CACHE: CacheSlot = { name: "web-agent-whisper-kitten", perFile: true };
/** KokoroTTS.generate checks this name and passes its first letter ("a" = en-us) to eSpeak. Kitten speaks English only. */
const PHONEME_VOICE = "af_heart";
/** The output rate of the Kitten model. */
export const KITTEN_RATE = 24000;
/**
 * Fixed linear gain per speaker to bring Kitten to about -20 dBFS mean speech level like the other voices.
 * Measured once (serena is about 6.8 dB louder than danny); no measuring while the page runs.
 */
export const KITTEN_SPEAKER_GAIN: Readonly<Record<string, number>> = {
  serena: 0.47,
  danny: 1.03,
};

function message(e: unknown): string {
  return e instanceof Error ? e.message : String(e);
}

/**
 * The Kitten worker's message handler. One load; pieces one at a time, in the order asked.
 * The text rules and the tokenizer are Kokoro's (kokoro-js); the model, the voice rows and the
 * symbol conversion are Kitten's.
 */
export function createKittenHandler(deps: KittenWorkerDeps): (msg: KittenRequest) => Promise<void> {
  let loaded: Promise<{ tts: KittenTtsLike; speaker: string }> | null = null;
  let chain: Promise<void> = Promise.resolve();

  async function load(
    msg: Extract<KittenRequest, { type: "load" }>,
    later: (job: () => Promise<void>) => void,
  ): Promise<{ tts: KittenTtsLike; speaker: string }> {
    deps.allow(msg.modelUrl);
    deps.allow(msg.wasmUrl);
    const base = `${msg.modelUrl}${msg.dir}/`;
    const modelFile = msg.files.model;
    const voicesFile = msg.files.voices;
    if (!modelFile) throw new Error(`models.json: the voice model "${msg.dir}" has no file "model"`);
    if (!voicesFile) throw new Error(`models.json: the voice model "${msg.dir}" has no file "voices"`);
    const libs = await deps.loadLibs();
    const { transformers, ort, KokoroTTS } = libs;
    transformers.env.allowRemoteModels = false;
    transformers.env.allowLocalModels = true;
    transformers.env.localModelPath = msg.modelUrl;
    transformers.env.useCustomCache = true;
    transformers.env.customCache = deferredCache(deps.caches, "transformers-cache", deps, later);
    const wasm = wasmPaths(msg.wasmUrl);
    if (transformers.env.backends.onnx.wasm) transformers.env.backends.onnx.wasm.wasmPaths = wasm;
    ort.env.wasm.wasmPaths = wasm;

    const files = new Map<string, { loaded: number; total: number }>();
    const expected = ["model", "voices"] as const;
    let lastPct = -1;
    const onBytes = (file: string) => (loadedBytes: number, total: number): void => {
      files.set(file, { loaded: loadedBytes, total });
      lastPct = Math.max(lastPct < 0 ? 0 : lastPct, overallPercent(files, expected));
      deps.post({ type: "progress", loaded: lastPct, total: 100 }); // every report is a sign of life
    };
    const fetchDeps = { ...deps, later };
    const [modelBytes, voicesBytes] = await Promise.all([
      cachedFetch(`${base}${modelFile.path}`, modelFile.sha256, fetchDeps, onBytes("model"), KITTEN_CACHE),
      cachedFetch(`${base}${voicesFile.path}`, voicesFile.sha256, fetchDeps, onBytes("voices"), KITTEN_CACHE),
    ]);
    deps.post({ type: "step", step: "unpack" });
    const voices = await readVoicesNpz(voicesBytes, libs.inflate);
    const rows = voices[msg.speaker];
    if (!rows) {
      throw new Error(`voices_en.npz has no voice "${msg.speaker}"; use one of: ${Object.keys(voices).join(", ")}`);
    }
    deps.post({ type: "step", step: "start" });
    const tokenizer = await transformers.AutoTokenizer.from_pretrained(msg.dir);
    const session = await ort.InferenceSession.create(modelBytes, {
      executionProviders: ["wasm"],
      graphOptimizationLevel: "all",
    });
    const missing = ["input_ids", "style", "speed"].filter((n) => !session.inputNames.includes(n));
    if (missing.length > 0 || !session.outputNames.includes("waveform")) {
      const names = `inputs ${session.inputNames.join(", ")}; outputs ${session.outputNames.join(", ")}`;
      await session.release().catch(() => undefined);
      throw new Error(`the Kitten model has unknown inputs or outputs (${names})`);
    }
    const modelFn: KittenModelFn = async ({ input_ids, speed }) => {
      const len = input_ids.dims[input_ids.dims.length - 1] ?? 0;
      const row = Math.min(Math.max(len - 2, 0), 509);
      const style = rows.slice(row * 256, row * 256 + 256);
      const out = await session.run({
        input_ids: new ort.Tensor("int64", input_ids.data, input_ids.dims),
        style: new ort.Tensor("float32", style, [1, 256]),
        speed: new ort.Tensor("float32", Float32Array.from(speed.data as Float32Array), [1]),
      });
      return { waveform: out.waveform as KokoroTensorLike };
    };
    const tokenizerFn: KittenTokenizerFn = (text, options) => tokenizer(kittenSymbols(text), options);
    const tts = new KokoroTTS(modelFn, tokenizerFn);
    // kokoro-js's generate_from_ids reads a Kokoro voice file for the style. Kitten's voice rows are in
    // voices_en.npz, which modelFn reads, so this replacement does not fetch a voice file.
    tts.generate_from_ids = async (ids, options) => {
      const speed = options?.speed ?? 1;
      const out = await modelFn({
        input_ids: ids,
        speed: { type: "float32", data: Float32Array.from([speed]), dims: [1] },
      });
      return { audio: new Float32Array(out.waveform.data as Float32Array), sampling_rate: KITTEN_RATE };
    };
    return { tts, speaker: msg.speaker };
  }

  return async (msg) => {
    if (msg.type === "visible") {
      deps.setVisible(msg.visible);
      return;
    }
    if (msg.type === "load") {
      if (loaded) return; // one load per worker; the engine makes a new worker for a new attempt
      const writes = createLaterQueue();
      loaded = load(msg, (job) => writes.add(job));
      try {
        await loaded;
        deps.post({ type: "ready", speaker: msg.speaker });
        void writes.run();
      } catch (e) {
        deps.post({
          type: "error",
          kind: "load",
          message: message(e),
          ...(deps.stalled() ? { stall: true } : {}),
        });
      }
      return;
    }
    const run = chain.then(async () => {
      try {
        if (!loaded) throw new Error("not loaded");
        const { tts, speaker } = await loaded;
        const out = await tts.generate(msg.text, { voice: PHONEME_VOICE, speed: msg.speed });
        const samples = new Float32Array(out.audio); // own buffer, so it can be transferred
        applyGain(samples, KITTEN_SPEAKER_GAIN[speaker] ?? 1);
        deps.post({ type: "audio", id: msg.id, samples, sampleRate: out.sampling_rate }, [samples.buffer]);
      } catch (e) {
        deps.post({ type: "error", kind: "speak", id: msg.id, message: message(e) });
      }
    });
    chain = run;
    await run;
  };
}
