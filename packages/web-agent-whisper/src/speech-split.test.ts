import { describe, expect, it } from "vitest";
import { cutSentence, PIECE_MAX_CHARS, splitPieces, splitSentences } from "./speech-split.js";

describe("splitPieces", () => {
  it("S1 a sentence of exactly 250 characters is one piece", () => {
    const s = `${"a".repeat(PIECE_MAX_CHARS - 1)}.`;
    expect(splitPieces(s)).toEqual([s]);
  });
  it("S2 251 characters with a comma cut after the last comma", () => {
    const s = `${"a".repeat(200)}, ${"b".repeat(49)}`;
    expect(s.length).toBe(251);
    expect(cutSentence(s)).toEqual([`${"a".repeat(200)},`, "b".repeat(49)]);
  });
  it("S3 600 characters, no full stop, keep every word in order", () => {
    const words = Array.from({ length: 100 }, (_, i) => `w${String(i).padStart(3, "0")}`); // 100 × 4 + spaces
    const s = `${words.join(" ")} ${words.slice(0, 20).join(" ")}`;
    const pieces = splitPieces(s);
    expect(pieces.every((p) => p.length <= PIECE_MAX_CHARS)).toBe(true);
    expect(pieces.join(" ").split(" ")).toEqual(s.split(" "));
  });
  it("S4 no space: a hard cut never splits a surrogate pair", () => {
    const s = `${"x".repeat(249)}😀${"y".repeat(10)}`; // the pair sits at 249-250
    const pieces = cutSentence(s);
    expect(pieces[0]).toBe("x".repeat(249));
    expect(pieces.join("")).toBe(s);
  });
  it("S5 '; ' and ': ' also cut; the last one in the first 250 characters wins", () => {
    const s = `${"a".repeat(100)}; ${"b".repeat(100)}: ${"c".repeat(100)}`;
    expect(cutSentence(s)[0]).toBe(`${"a".repeat(100)}; ${"b".repeat(100)}:`);
  });
  it("S6 three sentences stay three pieces", () => {
    expect(splitPieces("One. Two! Three?").map((p) => p.trim())).toEqual(["One.", "Two!", "Three?"]);
  });
  it("S7 splits Chinese and Vietnamese sentences with the voice's language", () => {
    expect(splitPieces("你好。世界！", "zh")).toEqual(["你好。", "世界！"]);
    expect(splitPieces("Câu một. Câu hai.", "vi")).toEqual(["Câu một.", "Câu hai."]);
    expect(splitSentences("Một câu. Hai câu.", "vi").length).toBe(2);
  });
  it("S8 a language tag the browser does not know falls back to the default locale", () => {
    expect(splitSentences("One. Two.", "not a tag!").length).toBe(2);
  });
});
