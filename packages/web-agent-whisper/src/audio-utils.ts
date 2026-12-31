/** RMS below this (-60 dBFS) counts as silence (refine finding 6). */
export const SILENCE_RMS = 0.001;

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

/** 0 → "0:00", 7 → "0:07", 125 → "2:05". Input in whole seconds. */
export function formatElapsed(seconds: number): string {
  const s = Math.max(0, Math.floor(seconds));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;
}

/** Overall percent across files: floor(100 * Σloaded / Σtotal), 0 when no total is known, capped at 100. */
export function overallPercent(files: Map<string, { loaded: number; total: number }>): number {
  let loaded = 0;
  let total = 0;
  for (const f of files.values()) {
    loaded += f.loaded;
    total += f.total;
  }
  return total > 0 ? Math.min(100, Math.floor((100 * loaded) / total)) : 0;
}

/** Ensures one trailing "/" and resolves against `base` (the page URL). */
export function folderUrl(url: string, base: string): string {
  const abs = new URL(url, base).href;
  return abs.endsWith("/") ? abs : abs + "/";
}
