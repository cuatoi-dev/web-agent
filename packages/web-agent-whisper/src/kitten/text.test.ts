import { describe, expect, it } from "vitest";
import { kittenSymbols, SYMBOL_MAP } from "./text.js";

describe("kittenSymbols", () => {
  it("writes Kitten's phonemes in the symbols of Kokoro's tokenizer, in the decided order", () => {
    // "looking up your orders now" without the conversion came out wrong; this is the form Kokoro's tokenizer reads.
    expect(kittenSymbols("lˈʊkɪŋ ʌp jˈɔːɹ ˈɔːɹdəɹz nˈaʊ")).toBe("lˈʊkɪŋ ʌp jˈɔɹ ˈɔɹdəɹz nˈW");
    expect(kittenSymbols("hɛloʊ")).toBe("hɛlO");
    expect(kittenSymbols("eɪ aɪ aʊ ɔɪ")).toBe("A I W Y");
    expect(kittenSymbols("dʒ tʃ ɾ ʔ")).toBe("ʤ ʧ T t");
    expect(kittenSymbols("r o")).toBe("ɹ ɔ");
    // ɜːɹ is replaced before ɜː, and the left-over length mark is dropped
    expect(kittenSymbols("ɜːɹ ɜː ɚɹ ɚ")).toBe("ɜɹ ɜɹ əɹ əɹ");
  });

  it("keeps the decided pairs in order", () => {
    expect(SYMBOL_MAP.map(([from]) => from)).toEqual([
      "aɪ", "aʊ", "eɪ", "ɔɪ", "oʊ", "əʊ", "dʒ", "tʃ", "ɜːɹ", "ɜː", "ɚɹ", "ɚ", "ɪə", "əl", "ɐ", "ː", "ɾ", "ʔ", "o", "r",
    ]);
  });
});
