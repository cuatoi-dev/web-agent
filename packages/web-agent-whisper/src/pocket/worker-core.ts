import { applyGain, overallPercent } from "../audio-utils.js";
import { cachedFetch, createLaterQueue } from "../cached-fetch.js";
import { wasmPaths } from "../kokoro-model.js";
import type { CacheSlot, KokoroOrtLib, KokoroOrtSession } from "../kokoro.types.js";
import type { LoadedPocket, PocketLanguage, PocketRequest, PocketWorkerDeps } from "./pocket.types.js";
import {
  joinChunks, limitPeak, neutralStress, POCKET_INPUT_NAMES, POCKET_OUTPUT_NAMES, resolveSpeaker,
  rewriteVietnameseDates, speakerGain,
} from "./text.js";

/** The browser cache of the Pocket Voices files. It keeps one copy of each file. */
export const POCKET_CACHE: CacheSlot = { name: "web-agent-whisper-pocket", perFile: true };
/** The output sample rate of both Pocket Voices models (24 kHz mono). */
export const POCKET_RATE = 24000;
/** Silence added after a chunk ending in `.`, `!` or `?` when more chunks follow (scaled by 1 / speed). */
export const SENTENCE_GAP_SEC = 0.25;

function errorMessage(e: unknown): string {
  return e instanceof Error ? e.message : String(e);
}

function fileName(url: string): string {
  const clean = url.split("?")[0] ?? url;
  return clean.slice(clean.lastIndexOf("/") + 1);
}

/**
 * Fetches a text-rule script at its versioned address (`?v=<sha256>`) and checks its sha256 without
 * using Cache Storage. This ensures the bytes verified here are the bytes `import(url)` loads next,
 * rather than a stale cached copy beside a changed server file.
 */
async function fetchAndVerifyScript(url: string, sha256: string, deps: PocketWorkerDeps): Promise<void> {
  const res = await deps.fetch(url);
  if (!res.ok) throw new Error(`${fileName(url)}: HTTP ${res.status}`);
  const bytes = new Uint8Array(await res.arrayBuffer());
  if (deps.digest) {
    const actual = await deps.digest(bytes);
    if (actual !== sha256) throw new Error(`${fileName(url)} is damaged: its sha256 is ${actual}, not ${sha256}`);
  }
}

function makeInt64Row(ort: KokoroOrtLib, values: readonly number[]): unknown {
  return new ort.Tensor("int64", BigInt64Array.from(values, (v) => BigInt(v)), [1, values.length]);
}

function makeInt64One(ort: KokoroOrtLib, value: number): unknown {
  return new ort.Tensor("int64", BigInt64Array.from([BigInt(value)]), [1]);
}

function makeFloatOne(ort: KokoroOrtLib, value: number): unknown {
  return new ort.Tensor("float32", Float32Array.from([value]), [1]);
}

/**
 * The Pocket Voices worker's message handler. One load; pieces one at a time, in arrival order.
 * Every text-rule script is verified against its sha256 in `models.json` before `import()` runs it.
 */
export function createPocketHandler(deps: PocketWorkerDeps): (msg: PocketRequest) => Promise<void> {
  let loaded: Promise<LoadedPocket> | null = null;
  let chain: Promise<void> = Promise.resolve();

  async function runModel(
    ort: KokoroOrtLib,
    session: KokoroOrtSession,
    phonemeIds: readonly number[],
    toneIds: readonly number[],
    sylPos: readonly number[],
    stress: Float32Array,
    voiceId: number,
    speed: number,
  ): Promise<Float32Array> {
    const out = await session.run({
      phoneme_ids: makeInt64Row(ort, phonemeIds),
      tone_ids: makeInt64Row(ort, toneIds),
      syl_pos: makeInt64Row(ort, sylPos),
      voice_id: makeInt64One(ort, voiceId),
      speed: makeFloatOne(ort, speed),
      pitch_shift: makeFloatOne(ort, 0),
      pause: makeFloatOne(ort, 1),
      stress: new ort.Tensor("float32", stress, [1, phonemeIds.length, 3]),
    });
    const audioTensor = out.audio as { data: Float32Array };
    return limitPeak(new Float32Array(audioTensor.data));
  }

  async function synthesizeVi(state: Extract<LoadedPocket, { language: "vi" }>, text: string, speed: number): Promise<Float32Array> {
    const normalized = state.viG2p.normalizeText(rewriteVietnameseDates(text));
    const chunks = state.viG2p.chunkText(normalized);
    if (chunks.length === 0) return new Float32Array(0);
    const parts: Float32Array[] = [];
    for (let i = 0; i < chunks.length; i++) {
      const utt = state.viG2p.phonemize(chunks[i]);
      if (utt.phonemeIds.length <= 2) continue; // only <bos> and <eos>
      const stress = Float32Array.from(state.viG2p.stressFeatures(utt, 1));
      const speech = await runModel(
        state.ort, state.session, utt.phonemeIds, utt.toneIds, utt.sylPos, stress, state.voiceId, speed,
      );
      parts.push(speech);
      if (i + 1 < chunks.length && /[.!?]$/.test(chunks[i])) {
        const gapSamples = Math.round((SENTENCE_GAP_SEC / Math.max(speed, 0.1)) * POCKET_RATE);
        parts.push(new Float32Array(gapSamples));
      }
    }
    return applyGain(joinChunks(parts), speakerGain(state.language, state.speaker));
  }

  async function synthesizeZh(state: Extract<LoadedPocket, { language: "zh" }>, text: string, speed: number): Promise<Float32Array> {
    const normalized = state.zhNorm.normalize(text);
    const phones = state.zhG2p.textToPhones(normalized);
    const utt = state.zhG2p.tokensFromPhones(phones, normalized);
    if (utt.phoneme_ids.length <= 2) return new Float32Array(0); // only <bos> and <eos>
    const stress = neutralStress(utt.phoneme_ids.length);
    const speech = await runModel(
      state.ort, state.session, utt.phoneme_ids, utt.tone_ids, utt.syl_pos, stress, state.voiceId, speed,
    );
    return applyGain(speech, speakerGain(state.language, state.speaker));
  }

  async function load(
    msg: Extract<PocketRequest, { type: "load" }>,
    later: (job: () => Promise<void>) => void,
  ): Promise<LoadedPocket> {
    deps.allow(msg.modelUrl);
    deps.allow(msg.wasmUrl);
    const base = `${msg.modelUrl}${msg.dir}/`;
    const language: PocketLanguage = msg.language;
    const modelFile = msg.files.model;
    const g2pFile = msg.files.g2p;
    const extraRole = language === "vi" ? "lexicon" : "normalize";
    const extraFile = msg.files[extraRole];
    if (!modelFile) throw new Error(`models.json: the voice model "${msg.dir}" has no file "model"`);
    if (!g2pFile) throw new Error(`models.json: the voice model "${msg.dir}" has no file "g2p"`);
    if (language === "zh" && !extraFile) {
      throw new Error(`models.json: the voice model "${msg.dir}" has no file "normalize"`);
    }
    const { speaker, voiceId } = resolveSpeaker(language, msg.speaker);

    const files = new Map<string, { loaded: number; total: number }>();
    let lastPct = -1;
    const onBytes = (file: string) => (loadedBytes: number, total: number): void => {
      files.set(file, { loaded: loadedBytes, total });
      lastPct = Math.max(lastPct < 0 ? 0 : lastPct, overallPercent(files));
      deps.post({ type: "progress", loaded: lastPct, total: 100 }); // every report is a sign of life
    };

    const g2pUrl = `${base}${g2pFile.path}?v=${g2pFile.sha256}`;
    const extraUrl = extraFile ? `${base}${extraFile.path}?v=${extraFile.sha256}` : null;
    // The model uses Cache Storage; text-rule scripts are fetched and sha256-checked directly at their
    // versioned URLs BEFORE importing them, so the verified bytes are the ones import() runs.
    const checks: Promise<unknown>[] = [
      cachedFetch(`${base}${modelFile.path}`, modelFile.sha256, { ...deps, later }, onBytes("model"), POCKET_CACHE),
      fetchAndVerifyScript(g2pUrl, g2pFile.sha256, deps),
    ];
    if (extraFile && extraUrl) checks.push(fetchAndVerifyScript(extraUrl, extraFile.sha256, deps));
    const [modelBytes] = (await Promise.all(checks)) as [Uint8Array<ArrayBuffer>];

    // Load the checked scripts from the exact same versioned own-server addresses (never eval).
    deps.post({ type: "step", step: "unpack" });
    if (extraUrl) await deps.importScript(extraUrl);
    await deps.importScript(g2pUrl);
    const globals = deps.getGlobals();

    deps.post({ type: "step", step: "start" });
    const ort = await deps.loadOrt();
    ort.env.wasm.wasmPaths = wasmPaths(msg.wasmUrl);
    const session = await ort.InferenceSession.create(modelBytes, {
      executionProviders: ["wasm"],
      graphOptimizationLevel: "all",
    });
    const missingIn = POCKET_INPUT_NAMES.filter((n) => !session.inputNames.includes(n));
    const missingOut = POCKET_OUTPUT_NAMES.filter((n) => !session.outputNames.includes(n));
    if (missingIn.length > 0 || missingOut.length > 0) {
      const names = `inputs ${session.inputNames.join(", ")}; outputs ${session.outputNames.join(", ")}`;
      await session.release().catch(() => undefined);
      throw new Error(`the Pocket model has unknown inputs or outputs (${names})`);
    }

    if (language === "vi") {
      if (!globals.TinyVocaG2P) {
        await session.release().catch(() => undefined);
        throw new Error(`the Pocket text rules "${g2pFile.path}" did not define TinyVocaG2P`);
      }
      if (extraFile && globals.TINYVOCA_EN) globals.TinyVocaG2P.setEnglishLexicon(globals.TINYVOCA_EN);
      return { language: "vi", speaker, voiceId, ort, session, viG2p: globals.TinyVocaG2P };
    }
    if (!globals.TinyVocaZhNormalize || !globals.TinyVocaZhG2P) {
      await session.release().catch(() => undefined);
      throw new Error(`the Pocket text rules for "${msg.dir}" did not define TinyVocaZhNormalize and TinyVocaZhG2P`);
    }
    return {
      language: "zh",
      speaker,
      voiceId,
      ort,
      session,
      zhNorm: globals.TinyVocaZhNormalize,
      zhG2p: globals.TinyVocaZhG2P,
    };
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
        const state = await loaded;
        deps.post({ type: "ready", speaker: resolveSpeaker(state.language, msg.speaker).speaker });
        void writes.run();
      } catch (e) {
        deps.post({
          type: "error",
          kind: "load",
          message: errorMessage(e),
          ...(deps.stalled() ? { stall: true } : {}),
        });
      }
      return;
    }
    const run = chain.then(async () => {
      try {
        if (!loaded) throw new Error("not loaded");
        const state = await loaded;
        const samples = state.language === "vi"
          ? await synthesizeVi(state, msg.text, msg.speed)
          : await synthesizeZh(state, msg.text, msg.speed);
        deps.post({ type: "audio", id: msg.id, samples, sampleRate: POCKET_RATE }, [samples.buffer]);
      } catch (e) {
        deps.post({ type: "error", kind: "speak", id: msg.id, message: errorMessage(e) });
      }
    });
    chain = run;
    await run;
  };
}
