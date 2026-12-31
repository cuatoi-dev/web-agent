import type { OpenSegment, SegmentEvent, Segmenter, SegmenterSettings } from "./types.js";

const RATE = 16000;
const MS = RATE / 1000;
const LEAD = 300 * MS;
const TRAIL = 500 * MS;
const START = 0.5;
const END = 0.35;
const MIN_VOICED = 6;

function join(parts: Float32Array[]): Float32Array {
  const out = new Float32Array(parts.reduce((n, p) => n + p.length, 0));
  let o = 0;
  for (const p of parts) {
    out.set(p, o);
    o += p.length;
  }
  return out;
}

/** Cuts a stream of scored 512-sample frames into speech segments, a "hearing" mark and a "break". */
export function createSegmenter(
  emit: (event: SegmentEvent) => void,
  settings: Partial<SegmenterSettings> = {},
): Segmenter {
  const min = (settings.minSegmentMs ?? 3000) * MS;
  const pause = (settings.pauseMs ?? 500) * MS;
  const max = (settings.maxSegmentMs ?? 8000) * MS;
  let pos = 0; // samples received
  let speaking = false;
  let breakSent = true; // no BREAK before the first speech
  let spokenEnd = 0; // end of the last voiced frame of confirmed speech
  let lead = new Float32Array(0);
  let seg: OpenSegment | null = null;

  const keepLead = (audio: Float32Array): void => {
    lead = audio.slice(Math.max(0, audio.length - LEAD));
  };

  function confirm(s: OpenSegment): void {
    s.confirmed = true;
    breakSent = false;
    emit({ type: "hearing" });
  }

  function close(s: OpenSegment): void {
    const all = join(s.parts);
    const end = Math.min(s.lastEnd + TRAIL, s.start + Math.max(max, s.lastEnd - s.start), pos);
    emit({ type: "segment", start: s.start, audio: all.slice(0, end - s.start) });
    keepLead(all);
    seg = null;
  }

  function hardCut(s: OpenSegment): void {
    const all = join(s.parts);
    // Search the last second before the limit, not the last second of all the audio: the audio can
    // already be longer than the limit when speech returns after a long pause.
    const limit = Math.min(all.length, max);
    const from = Math.max(0, limit - RATE);
    const win = 100 * MS;
    const hop = 10 * MS;
    let best = from;
    let low = Infinity;
    for (let i = from; i + win <= limit; i += hop) {
      let e = 0;
      for (let k = i; k < i + win; k += 1) e += all[k] * all[k];
      if (e < low) {
        low = e;
        best = i;
      }
    }
    const cut = best + win / 2; // always at least 50 ms before the newest sample
    emit({ type: "segment", start: s.start, audio: all.slice(0, cut) }); // not trimmed
    const start = s.start + cut;
    // The newest frame is voiced, so the rest always holds speech: it stays confirmed.
    seg = {
      start,
      parts: [all.slice(cut)],
      voiced: s.voiced.filter((t) => t + 512 > start),
      lastEnd: s.lastEnd,
      confirmed: true,
    };
  }

  return (audio, score) => {
    const t0 = pos;
    pos += audio.length;
    const voiced = score >= START || (speaking && score >= END);
    speaking = voiced;
    if (voiced && !seg) {
      seg = { start: t0 - lead.length, parts: [lead], voiced: [], lastEnd: 0, confirmed: false };
    }
    if (seg) seg.parts.push(audio);
    else keepLead(join([lead, audio]));
    if (voiced && seg) {
      seg.voiced.push(t0);
      seg.lastEnd = pos;
      if (!seg.confirmed && seg.voiced.length >= MIN_VOICED) confirm(seg);
      if (seg.confirmed) spokenEnd = pos;
    }
    if (seg && !seg.confirmed && pos - seg.lastEnd >= pause) {
      keepLead(join(seg.parts)); // a click
      seg = null;
    }
    if (seg?.confirmed) {
      if (seg.lastEnd - seg.voiced[0] >= min && pos - seg.lastEnd >= pause) close(seg);
      else if (seg.lastEnd - seg.start >= max) hardCut(seg);
    }
    // A click does not restart this wait: only confirmed speech moves spokenEnd.
    if (!breakSent && !(seg && !seg.confirmed) && pos - spokenEnd >= max) {
      if (seg) close(seg);
      emit({ type: "break" });
      breakSent = true;
    }
  };
}
