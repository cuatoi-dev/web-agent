import type { AsrTokenizer } from "./types.js";

// Dollar, pound, euro and yen. Written as escapes so a host that serves this script with the wrong
// character set cannot change them.
const CURRENCY_SYMBOLS = ["$", "\u00a3", "\u20ac", "\u00a5"];

/** Every token and token sequence that writes a currency symbol, for `bad_words_ids`. */
export function buildCurrencyBadWords(tokenizer: AsrTokenizer): number[][] {
  const vocab = tokenizer.model.vocab;
  const out: number[][] = [];
  const seen = new Set<string>();
  const add = (ids: number[]): void => {
    if (ids.length === 0) return;
    const key = ids.join(",");
    if (seen.has(key)) return;
    seen.add(key);
    out.push(ids);
  };
  for (const symbol of CURRENCY_SYMBOLS) {
    for (let id = 0; id < vocab.length; id += 1) {
      if (!vocab[id]) continue;
      let text: string;
      try {
        text = tokenizer.decode([id]);
      } catch {
        continue;
      }
      if (text.includes(symbol)) add([id]);
    }
    add(tokenizer.encode(symbol, { add_special_tokens: false }));
    add(tokenizer.encode(` ${symbol}`, { add_special_tokens: false }));
  }
  return out;
}
