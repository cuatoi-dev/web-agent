import { limitPeak } from "../audio-utils.js";
import type { PocketLanguage } from "./pocket.types.js";

export { limitPeak };

/** Default speaker for each Pocket Voices language. */
export const DEFAULT_SPEAKERS: Record<PocketLanguage, string> = {
  vi: "female",
  zh: "female-2",
};

/** Speaker name to ONNX `voice_id` for Vietnamese (`tiny-voca-vi` v0.2.3). */
export const VI_SPEAKERS: Readonly<Record<string, number>> = {
  female: 1,
  male: 0,
};

/** Speaker name to ONNX `voice_id` for Chinese (`pocket-zh` manifest order: `["male-1", "female-2"]`). */
export const ZH_SPEAKERS: Readonly<Record<string, number>> = {
  "female-2": 1,
  "male-1": 0,
};

/** The 8 ONNX inputs shared by both `pocket-vi` v0.2.3 and `pocket-zh`. */
export const POCKET_INPUT_NAMES: readonly string[] = [
  "phoneme_ids",
  "tone_ids",
  "syl_pos",
  "voice_id",
  "speed",
  "pitch_shift",
  "pause",
  "stress",
];

/** The required ONNX output name shared by both Pocket Voices models. */
export const POCKET_OUTPUT_NAMES: readonly string[] = ["audio"];

const VI_DAY_MONTH = /(?<![\p{L}\p{N}])(ngày)(\s+)(\d{1,2})\/(\d{1,2})(?![/\d])/giu;

/**
 * Rewrites `ngày d/m` (any case for `ngày`, day 1–31, month 1–12, not followed by `/` or a digit)
 * to `ngày d tháng m`. Upstream `pocket-vi` `g2p.js` only expands `dd/mm/yyyy`. Everything else
 * stays untouched, including fractions like `1/2`.
 */
export function rewriteVietnameseDates(text: string): string {
  return text.normalize("NFC").replace(VI_DAY_MONTH, (match, word: string, space: string, d: string, m: string) => {
    const day = Number(d);
    const month = Number(m);
    if (day < 1 || day > 31 || month < 1 || month > 12) return match;
    return `${word}${space}${d} tháng ${m}`;
  });
}

/** Picks the Pocket language pipeline from a model entry's `languages` array. */
export function detectPocketLanguage(languages: readonly string[]): PocketLanguage {
  const first = (languages[0] ?? "").toLowerCase().split("-")[0];
  if (first === "vi" || first === "zh") return first;
  throw new Error(`pocket runtime supports "vi" and "zh", not "${languages[0] ?? ""}"`);
}

/** Resolves a speaker name (or the language default) to its ONNX `voice_id`. */
export function resolveSpeaker(language: PocketLanguage, speaker: string | undefined): { speaker: string; voiceId: number } {
  const table = language === "vi" ? VI_SPEAKERS : ZH_SPEAKERS;
  const chosen = speaker ?? DEFAULT_SPEAKERS[language];
  const voiceId = table[chosen];
  if (voiceId === undefined) {
    throw new Error(`pocket-${language} has no speaker "${chosen}"; use one of: ${Object.keys(table).join(", ")}`);
  }
  return { speaker: chosen, voiceId };
}

/**
 * Neutral `[duration, pitch, energy]` rows for Chinese tokens.
 * `TinyVocaZhG2P.tokensFromPhones()` fills `stress` with zeros; feeding duration factor `0`
 * collapses speech to a fraction of a second. `[1, 0, 0]` keeps the model's predicted durations.
 */
export function neutralStress(tokenCount: number): Float32Array {
  const out = new Float32Array(tokenCount * 3);
  for (let i = 0; i < tokenCount; i++) out[i * 3] = 1;
  return out;
}

/**
 * Fixed linear gain per speaker so the Pocket voices share one loudness near -20 dBFS mean speech level
 * with Kitten and Kokoro. Measured once; no measuring while the page runs.
 */
export const POCKET_SPEAKER_GAIN: Readonly<Record<PocketLanguage, Readonly<Record<string, number>>>> = {
  vi: { female: 1.4, male: 1.9 },
  zh: { "female-2": 1, "male-1": 1 },
};

/** The fixed loudness gain of a Pocket speaker (1 when the speaker has no entry). */
export function speakerGain(language: PocketLanguage, speaker: string): number {
  return POCKET_SPEAKER_GAIN[language][speaker] ?? 1;
}

/** Concatenates PCM chunks into a single transferable buffer. */
export function joinChunks(parts: readonly Float32Array[]): Float32Array {
  let total = 0;
  for (const p of parts) total += p.length;
  const out = new Float32Array(total);
  let offset = 0;
  for (const p of parts) {
    out.set(p, offset);
    offset += p.length;
  }
  return out;
}
