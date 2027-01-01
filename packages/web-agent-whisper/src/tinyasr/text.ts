/** The engine ends a piece cut in the middle of a sentence with "..." or "…". The user did not say it. */
export function tidyTinyasrText(text: string): string {
  return text.trim().replace(/\s*(\.\.\.|…)$/u, "").trim();
}

/** The words for the engine: trimmed, no empty ones, at most `max`, one per line. */
export function tinyasrWords(words: readonly string[], max: number): string {
  return words.map((w) => w.trim()).filter((w) => w !== "").slice(0, max).join("\n");
}
