import { describe, expect, it } from "vitest";
import { buildCurrencyBadWords } from "./currency.js";
import type { AsrTokenizer } from "./types.js";

/** A fake tokenizer: `texts[id]` is the decoded text of token `id`; `codes` maps text to ids. */
function tokenizer(texts: string[], codes: Record<string, number[]> = {}): AsrTokenizer {
  return {
    model: { vocab: texts.map((t) => (t === "" ? "" : "x")) },
    decode: (ids) => {
      const t = ids.map((i) => texts[i]).join("");
      if (t === undefined) throw new Error("bad id");
      return t;
    },
    encode: (text) => codes[text] ?? [],
  };
}

describe("buildCurrencyBadWords", () => {
  it("blocks every single token whose text contains a currency symbol", () => {
    const t = tokenizer(["hello", "$", " $", " ($", "£", " €", " ¥", "world"]);
    const out = buildCurrencyBadWords(t);
    for (const id of [1, 2, 3, 4, 5, 6]) expect(out).toContainEqual([id]);
    expect(out).not.toContainEqual([0]);
    expect(out).not.toContainEqual([7]);
  });

  it("adds the encoded symbol with and without a space, without special tokens", () => {
    const seen: [string, boolean][] = [];
    const t: AsrTokenizer = {
      model: { vocab: [] },
      decode: () => "",
      encode: (text, o) => {
        seen.push([text, o.add_special_tokens]);
        return text === "$" ? [10, 11] : text === " $" ? [12, 13] : [];
      },
    };
    const out = buildCurrencyBadWords(t);
    expect(out).toContainEqual([10, 11]);
    expect(out).toContainEqual([12, 13]);
    expect(seen.every(([, special]) => special === false)).toBe(true);
    expect(seen.map(([x]) => x)).toEqual(expect.arrayContaining(["$", " $", "£", " £", "€", " €", "¥", " ¥"]));
  });

  it("keeps a duplicate sequence once", () => {
    const t = tokenizer(["x", "$"], { "$": [1], " $": [1] });
    expect(buildCurrencyBadWords(t).filter((s) => s.join() === "1")).toHaveLength(1);
  });

  it("adds a symbol that takes two tokens, though neither token holds it", () => {
    const t = tokenizer(["a", "\uFFFD", "\uFFFD"], { "¥": [1, 2] });
    expect(buildCurrencyBadWords(t)).toContainEqual([1, 2]);
  });

  it("skips a token that cannot be decoded and returns [] for an empty tokenizer", () => {
    const bad: AsrTokenizer = {
      model: { vocab: ["x", "y"] },
      decode: (ids) => {
        if (ids[0] === 0) throw new Error("no");
        return "$";
      },
      encode: () => [],
    };
    expect(buildCurrencyBadWords(bad)).toEqual([[1]]);
    expect(buildCurrencyBadWords(tokenizer([]))).toEqual([]);
  });
});
