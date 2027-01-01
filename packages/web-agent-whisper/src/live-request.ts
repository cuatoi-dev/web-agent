import type { LivePart, LiveRequest } from "./live.types.js";

/** A part of a message that starts at sample `start`, with nothing shown yet. */
export function createPart(segId: number, start: number): LivePart {
  return {
    segId,
    start,
    shown: "",
    shownEnd: start,
    requestedSpeechEnd: 0,
    final: false,
    pending: null,
    split: null,
  };
}

/**
 * The request from sample `from` on: the audio after `from`, and only the speech spans after it.
 * Every offset stays a position in the original sound. Returns `req` itself when `from` is not after its start.
 */
export function requestFrom(req: LiveRequest, from: number): LiveRequest {
  if (from <= req.start) return req;
  const speech: Array<[number, number]> = [];
  for (const [s, e] of req.speech) if (e > from) speech.push([Math.max(s, from), e]);
  return { ...req, audio: req.audio.slice(from - req.start), start: from, speech };
}
