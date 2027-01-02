import type { KokoroLoaded, KokoroRequest, KokoroTtsLike, KokoroWorkerDeps } from "./kokoro.types.js";
import { createLaterQueue } from "./cached-fetch.js";
import { readKokoroEntry } from "./kokoro-manifest.js";
import { loadKokoroModel, TooLongError } from "./kokoro-model.js";

/** The address kokoro-js 1.2.1 fetches a voice from. The guard sends it to our own voice folder. */
export const KOKORO_VOICES_URL = "https://huggingface.co/onnx-community/Kokoro-82M-v1.0-ONNX/resolve/main/voices/";
/** kokoro-js's own voice cache. An old copy of a voice must not win over ours, so it is deleted. */
export const KOKORO_VOICE_CACHE = "kokoro-voices";
/** 510 rows of 256 float32. */
export const VOICE_FILE_BYTES = 510 * 256 * 4;
/** How often makePiece may halve a piece that is too long. */
export const MAX_SPLIT_DEPTH = 6;

function message(e: unknown): string {
  return e instanceof Error ? e.message : String(e);
}

/**
 * Where to cut a piece that is too long: the last space at or before the middle, else the first space after
 * it, else the middle, moved back by one if the middle is inside a surrogate pair. -1: nothing to cut.
 */
export function halfAt(text: string): number {
  if (text.length < 2) return -1;
  const middle = Math.floor(text.length / 2);
  const before = text.lastIndexOf(" ", middle);
  if (before > 0) return before;
  const after = text.indexOf(" ", middle);
  if (after > 0 && after < text.length - 1) return after;
  const code = text.charCodeAt(middle - 1);
  const at = code >= 0xd800 && code <= 0xdbff ? middle - 1 : middle;
  return at > 0 ? at : -1;
}

function join(parts: Float32Array[]): Float32Array {
  const out = new Float32Array(parts.reduce((n, p) => n + p.length, 0));
  let at = 0;
  for (const p of parts) {
    out.set(p, at);
    at += p.length;
  }
  return out;
}

/**
 * phonemizer 1.2.1 (eSpeak NG) silently drops digits past the 44th in one unbroken run. Runs of more
 * than 30 digits are separated by spaces so every digit is spoken and the 320-token split finds spaces.
 * Shorter numbers stay unchanged.
 */
export function spaceLongDigits(text: string): string {
  return text.replace(/\d{31,}/g, (run) => run.split("").join(" "));
}

/**
 * One piece of speech. When the model refuses the text as too long, the text is cut in two (halfAt) and
 * both halves are made, in order, and joined: one request of the page stays one answer. `onWorking` is
 * called after each half finishes, so the engine restarts its per-run timer.
 */
export async function makePiece(
  tts: KokoroTtsLike,
  text: string,
  voice: string,
  speed: number,
  depth = 0,
  onWorking?: () => void,
): Promise<{ audio: Float32Array; sampling_rate: number }> {
  const input = depth === 0 ? spaceLongDigits(text) : text;
  try {
    return await tts.generate(input, { voice, speed });
  } catch (e) {
    if (!(e instanceof TooLongError)) throw e;
    const at = halfAt(input);
    if (depth >= MAX_SPLIT_DEPTH || at < 0) throw new Error("the piece is too long for the model", { cause: e });
    const halves = [input.slice(0, at).trim(), input.slice(at).trim()].filter((h) => h.length > 0);
    const made = [];
    for (const half of halves) {
      made.push(await makePiece(tts, half, voice, speed, depth + 1, onWorking));
      onWorking?.();
    }
    return { audio: join(made.map((m) => m.audio)), sampling_rate: made[0].sampling_rate };
  }
}

/** The Kokoro worker's message handler. One load; pieces one at a time, in the order asked. */
export function createKokoroHandler(deps: KokoroWorkerDeps): (msg: KokoroRequest) => Promise<void> {
  let loaded: Promise<KokoroLoaded> | null = null;
  let chain: Promise<void> = Promise.resolve();

  async function load(modelUrl: string, wasmUrl: string, later: (job: () => Promise<void>) => void): Promise<KokoroLoaded> {
    deps.allow(modelUrl);
    deps.allow(wasmUrl);
    const entry = await readKokoroEntry(modelUrl, (input, init) => deps.fetch(input, init));
    const voiceDir = `${modelUrl}${entry.dir}/voices/`;
    deps.rewrite(KOKORO_VOICES_URL, voiceDir);
    // kokoro-js does not check the response of a voice file, so a 404 page would become a voice.
    for (const v of entry.voices) {
      // no-cache: revalidate, so an updated voice is found; kokoro-js's later read gets the fresh copy.
      const res = await deps.fetch(`${voiceDir}${v}.bin`, { cache: "no-cache" });
      const size = res.ok ? (await res.arrayBuffer()).byteLength : 0;
      if (size !== VOICE_FILE_BYTES) {
        throw new Error(res.ok ? `voice ${v}.bin has ${size} bytes, not ${VOICE_FILE_BYTES}` : `voice ${v}.bin: HTTP ${res.status}`);
      }
    }
    if (deps.caches) await deps.caches.delete(KOKORO_VOICE_CACHE).catch(() => false);
    const libs = await deps.loadLibs();
    const tts = await loadKokoroModel(
      libs,
      entry,
      modelUrl,
      wasmUrl,
      { ...deps, later },
      (l, t) => deps.post({ type: "progress", loaded: l, total: t }),
      () => deps.post({ type: "step", step: "start" }),
    );
    const known = entry.voices.filter((v) => v in tts.voices);
    if (known.length === 0) throw new Error(`kokoro-js knows none of the voices ${entry.voices.join(", ")}`);
    return { tts, voices: known };
  }

  return async (msg) => {
    if (msg.type === "visible") {
      deps.setVisible(msg.visible);
      return;
    }
    if (msg.type === "load") {
      if (loaded) return; // one load per worker; the engine makes a new worker for a new attempt
      const writes = createLaterQueue();
      loaded = load(msg.modelUrl, msg.wasmUrl, (job) => writes.add(job));
      try {
        const { voices } = await loaded;
        deps.post({ type: "ready", voices });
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
    // msg.type === "speak": one at a time
    const run = chain.then(async () => {
      try {
        if (!loaded) throw new Error("not loaded");
        const { tts } = await loaded;
        const out = await makePiece(tts, msg.text, msg.voice, msg.speed, 0, () =>
          deps.post({ type: "working", id: msg.id }),
        );
        const samples = new Float32Array(out.audio); // own buffer, so it can be transferred
        deps.post({ type: "audio", id: msg.id, samples, sampleRate: out.sampling_rate }, [samples.buffer]);
      } catch (e) {
        deps.post({ type: "error", kind: "speak", id: msg.id, message: message(e) });
      }
    });
    chain = run;
    await run;
  };
}
