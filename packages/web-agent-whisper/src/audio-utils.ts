/** RMS below this (-60 dBFS) counts as silence (refine finding 6). */
export const SILENCE_RMS = 0.001;

/** Peak ceiling shared by the voice engines: a louder sample than this would clip a 16-bit output. */
export const PEAK_CEILING = 0.98;

/** Soft peak limiter to prevent 16-bit DAC clipping when a model peaks above `ceiling`. */
export function limitPeak(audio: Float32Array, ceiling = PEAK_CEILING): Float32Array {
  let peak = 0;
  for (let i = 0; i < audio.length; i++) {
    const a = Math.abs(audio[i]);
    if (a > peak) peak = a;
  }
  if (peak > ceiling && peak > 0) {
    const f = ceiling / peak;
    for (let i = 0; i < audio.length; i++) audio[i] *= f;
  }
  return audio;
}

/**
 * Applies a fixed linear gain to finished samples in place, then limits the peak to `ceiling` (0.98).
 * The gain levels the voices against each other; nothing is measured while the page runs.
 */
export function applyGain(audio: Float32Array, gain: number, ceiling = PEAK_CEILING): Float32Array {
  if (gain !== 1) {
    for (let i = 0; i < audio.length; i++) audio[i] *= gain;
  }
  return limitPeak(audio, ceiling);
}

/** True when the recording holds no audible sound. Non-finite samples are skipped. */
export function isSilent(audio: Float32Array): boolean {
  let sum = 0;
  let n = 0;
  for (const x of audio) {
    if (!Number.isFinite(x)) continue;
    sum += x * x;
    n++;
  }
  return n === 0 || Math.sqrt(sum / n) < SILENCE_RMS;
}

/** Removes [BLANK_AUDIO]; a transcript that is only bracketed tags ("(silence)") becomes "". */
export function cleanTranscript(text: string): string {
  const t = text.replace(/\s*\[BLANK_AUDIO\]\s*/g, " ").trim();
  if (/^(\s*(\[[^\]]*\]|\([^)]*\))\s*)+$/.test(t)) return "";
  return t;
}

const SHORTEN_OVER = 8000; // a gap longer than 500 ms at 16 kHz is shortened
const SHORTEN_KEEP = 4000; // 250 ms of the gap stay on each side

/**
 * The copy of `audio` that goes to the speech model. `start` is the absolute sample of `audio[0]`; `speech`
 * holds the voiced spans as absolute [start, end] samples. In every gap between two spans that is longer than
 * 500 ms, the first and the last 250 ms stay and the middle is dropped: the model loses words after a long
 * silence. Samples outside the gaps (the lead, the trail, every voiced sample) arrive unchanged and in order.
 * Returns `audio` itself when no gap is long.
 */
export function shortenSilences(
  audio: Float32Array,
  start: number,
  speech: ReadonlyArray<readonly [number, number]>,
): Float32Array {
  const cuts: Array<[number, number]> = []; // relative [from, to) ranges to drop
  // The start of the audio counts as the end of a span: a part that starts inside a gap has a long silent lead.
  const edges: Array<readonly [number, number]> = speech.length > 0 ? [[start, start], ...speech] : [];
  for (let i = 0; i + 1 < edges.length; i += 1) {
    const gapStart = edges[i][1];
    const gapEnd = edges[i + 1][0];
    if (gapEnd - gapStart <= SHORTEN_OVER) continue;
    const from = Math.max(0, gapStart + SHORTEN_KEEP - start);
    const to = Math.min(audio.length, gapEnd - SHORTEN_KEEP - start);
    if (to > from) cuts.push([from, to]);
  }
  if (cuts.length === 0) return audio;
  const dropped = cuts.reduce((n, [a, b]) => n + (b - a), 0);
  const out = new Float32Array(audio.length - dropped);
  let read = 0;
  let write = 0;
  for (const [a, b] of cuts) {
    out.set(audio.subarray(read, a), write);
    write += a - read;
    read = b;
  }
  out.set(audio.subarray(read), write);
  return out;
}

/** 0 → "0:00", 7 → "0:07", 125 → "2:05". Input in whole seconds. */
export function formatElapsed(seconds: number): string {
  const s = Math.max(0, Math.floor(seconds));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;
}

/**
 * Overall percent across files:
 * - 0 until every file in `expected` (when given) has reported a positive total
 * - floor(100 * Σloaded / Σtotal) otherwise
 * - capped at 99 (100 is reported only together with "ready")
 */
export function overallPercent(
  files: Map<string, { loaded: number; total: number }>,
  expected?: readonly string[],
): number {
  if (expected && expected.length > 0) {
    for (const name of expected) {
      const entry = files.get(name);
      if (!entry || entry.total <= 0) return 0;
    }
  }
  let loaded = 0;
  let total = 0;
  for (const f of files.values()) {
    loaded += f.loaded;
    total += f.total;
  }
  return total > 0 ? Math.min(99, Math.floor((100 * loaded) / total)) : 0;
}

/** Ensures one trailing "/" and resolves against `base` (the page URL). */
export function folderUrl(url: string, base: string): string {
  const abs = new URL(url, base).href;
  return abs.endsWith("/") ? abs : abs + "/";
}
