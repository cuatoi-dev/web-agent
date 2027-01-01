/**
 * Kitten's phoneme symbols written the way Kokoro's tokenizer (and `phonemizer` 1.2.1) writes them.
 * Measured on 2027-01-01: 114 of Kitten's 119 symbols have the same number in Kokoro's tokenizer, and
 * the other five do not occur in English. Applied in this order.
 */
export const SYMBOL_MAP: ReadonlyArray<readonly [string, string]> = [
  ["aɪ", "I"], ["aʊ", "W"], ["eɪ", "A"], ["ɔɪ", "Y"], ["oʊ", "O"], ["əʊ", "O"],
  ["dʒ", "ʤ"], ["tʃ", "ʧ"], ["ɜːɹ", "ɜɹ"], ["ɜː", "ɜɹ"], ["ɚɹ", "əɹ"], ["ɚ", "əɹ"],
  ["ɪə", "iə"], ["əl", "ᵊl"], ["ɐ", "ə"], ["ː", ""], ["ɾ", "T"], ["ʔ", "t"], ["o", "ɔ"], ["r", "ɹ"],
];

/** Kitten's phonemes in the symbols of Kokoro's tokenizer. Without this, English words are wrong. */
export function kittenSymbols(text: string): string {
  let out = text;
  for (const [from, to] of SYMBOL_MAP) out = out.replaceAll(from, to);
  return out;
}
