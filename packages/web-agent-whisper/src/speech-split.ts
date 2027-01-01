/** Longest piece Kokoro gets in one request. kokoro-js 1.2.1 silently drops what is over its token limit. */
export const PIECE_MAX_CHARS = 250;

/**
 * Sentences with Intl.Segmenter in `language`, for example "vi" or "zh"; the whole text when the browser
 * has none. A language the browser does not know falls back to the default locale.
 */
export function splitSentences(text: string, language?: string): string[] {
  if (typeof Intl.Segmenter !== "function") return [text];
  let segmenter: Intl.Segmenter;
  try {
    segmenter = new Intl.Segmenter(language, { granularity: "sentence" });
  } catch {
    segmenter = new Intl.Segmenter(undefined, { granularity: "sentence" });
  }
  const parts: string[] = [];
  for (const seg of segmenter.segment(text)) {
    if (seg.segment.trim().length > 0) parts.push(seg.segment);
  }
  return parts.length > 0 ? parts : [text];
}

/**
 * Cuts one sentence into pieces of at most `max` characters. Over `max`: cut after the last ", ", "; "
 * or ": " in the first `max` characters, else at the last space, else at `max` (never inside a
 * surrogate pair).
 */
export function cutSentence(sentence: string, max: number = PIECE_MAX_CHARS): string[] {
  const pieces: string[] = [];
  let rest = sentence.trim();
  while (rest.length > max) {
    const window = rest.slice(0, max);
    const mark = Math.max(window.lastIndexOf(", "), window.lastIndexOf("; "), window.lastIndexOf(": "));
    let piece: string;
    if (mark > 0) {
      piece = rest.slice(0, mark + 1); // keeps the comma, drops the space
      rest = rest.slice(mark + 2);
    } else {
      const space = window.lastIndexOf(" ");
      if (space > 0) {
        piece = rest.slice(0, space);
        rest = rest.slice(space + 1);
      } else {
        let cut = max;
        const code = rest.charCodeAt(cut - 1);
        if (code >= 0xd800 && code <= 0xdbff) cut -= 1; // a high surrogate: keep the pair together
        piece = rest.slice(0, cut);
        rest = rest.slice(cut);
      }
    }
    piece = piece.trim();
    if (piece.length > 0) pieces.push(piece);
    rest = rest.trim();
  }
  if (rest.length > 0) pieces.push(rest);
  return pieces;
}

/** Every piece a voice speaks, in order: the sentences in `language`, each cut to at most PIECE_MAX_CHARS. */
export function splitPieces(text: string, language?: string): string[] {
  const pieces: string[] = [];
  for (const sentence of splitSentences(text, language)) pieces.push(...cutSentence(sentence));
  return pieces;
}
