import type { OpenSegment, SegmentEvent, Segmenter, SegmenterSettings } from "./types.js";

const RATE = 16000;
const MS = RATE / 1000;
const FRAME = 512;
const LEAD = 300 * MS;
const TRAIL = 500 * MS;
const MAX_PART = 28000 * MS;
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

const SPAN_GAP = 500 * MS;

/** Voiced frames (by start sample) inside [from, to) as spans; a gap of 500 ms or less joins two spans. */
function speechSpans(voiced: number[], from: number, to: number): Array<[number, number]> {
  const out: Array<[number, number]> = [];
  for (const t of voiced) {
    const s = Math.max(t, from);
    const e = Math.min(t + FRAME, to);
    if (e <= s) continue;
    const last = out[out.length - 1];
    if (last && s - last[1] <= SPAN_GAP) last[1] = e;
    else out.push([s, e]);
  }
  return out;
}

/** Resolve segmenter timings and warn once when `sendAfterMs` is smaller than `pauseMs`. */
export function resolveSegmenterSettings(
  settings: Partial<SegmenterSettings> = {},
): SegmenterSettings {
  const pauseMs = settings.pauseMs ?? 500;
  const rawSendAfterMs = settings.sendAfterMs ?? 2000;
  if (rawSendAfterMs < pauseMs) {
    console.warn(
      `[web-agent-whisper] sendAfterMs (${rawSendAfterMs}) is smaller than pauseMs (${pauseMs}); raising sendAfterMs to ${pauseMs}.`,
    );
    return { pauseMs, sendAfterMs: pauseMs };
  }
  return { pauseMs, sendAfterMs: rawSendAfterMs };
}

/** Cuts a stream of scored 512-sample frames into progressive requests, a "hearing" mark and a "close". */
export function createSegmenter(
  emit: (event: SegmentEvent) => void,
  settings: Partial<SegmenterSettings> = {},
): Segmenter {
  const resolved = resolveSegmenterSettings(settings);
  const pause = resolved.pauseMs * MS;
  const sendAfter = resolved.sendAfterMs * MS;
  let pos = 0; // samples received
  let speaking = false;
  let messageOpen = false;
  let spokenEnd = 0; // end of the last voiced frame of confirmed speech
  let nextPartId = 1;
  let lead = new Float32Array(0);
  let seg: OpenSegment | null = null;

  const keepLead = (audio: Float32Array): void => {
    lead = audio.slice(Math.max(0, audio.length - LEAD));
  };

  function openConfirmed(s: OpenSegment): void {
    s.confirmed = true;
    s.inBurst = true;
    s.burstVoiced = [];
    s.burstLastEnd = 0;
    messageOpen = true;
    spokenEnd = s.lastEnd;
    emit({ type: "hearing" });
  }

  function emitRequest(s: OpenSegment, final: boolean): void {
    const all = join(s.parts);
    s.parts = [all];
    const end = Math.min(s.lastEnd + TRAIL, s.start + MAX_PART, pos);
    if (end <= s.start) return;
    s.lastRequestedSpeechEnd = s.lastEnd;
    emit({
      type: "request",
      part: s.id,
      start: s.start,
      end,
      speechEnd: s.lastEnd,
      audio: all.slice(0, end - s.start),
      speech: speechSpans(s.voiced, s.start, end),
      final,
    });
  }

  function closeMessage(s: OpenSegment): void {
    // Safety net: speech that no pause has requested yet is requested now, as final.
    if (s.lastEnd > s.lastRequestedSpeechEnd) emitRequest(s, true);
    emit({ type: "close", part: s.id });
    keepLead(join(s.parts));
    seg = null;
    messageOpen = false;
  }

  function lastVoicedEndAtOrBefore(voiced: number[], limit: number): number {
    for (let i = voiced.length - 1; i >= 0; i -= 1) {
      const vEnd = voiced[i] + FRAME;
      if (vEnd <= limit) return vEnd;
    }
    return 0;
  }

  function hardCut(s: OpenSegment): void {
    const all = join(s.parts);
    // Search the last second before the 28 s limit, never before an already-requested pause.
    const limit = Math.min(all.length, MAX_PART);
    const minFrom = Math.max(0, limit - RATE);
    const reqOffset = s.lastRequestedSpeechEnd > s.start ? s.lastRequestedSpeechEnd - s.start : 0;
    const win = 100 * MS;
    const hop = 10 * MS;
    let cut: number;
    if (reqOffset >= limit - win) {
      // A pause was already requested right at the limit: cut there so no word is duplicated.
      cut = Math.min(all.length, reqOffset);
    } else {
      const from = Math.max(minFrom, reqOffset);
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
      cut = best + win / 2; // always at least 50 ms before limit
    }
    const leftEnd = s.start + cut;
    const leftSpeechEnd = Math.max(
      s.start,
      Math.min(s.lastEnd, lastVoicedEndAtOrBefore(s.voiced, leftEnd) || leftEnd),
    );
    s.lastRequestedSpeechEnd = leftSpeechEnd;
    emit({
      type: "request",
      part: s.id,
      start: s.start,
      end: leftEnd,
      speechEnd: leftSpeechEnd,
      audio: all.slice(0, cut),
      speech: speechSpans(s.voiced, s.start, leftEnd),
      final: true,
    });
    seg = {
      id: nextPartId++,
      start: leftEnd,
      parts: [all.slice(cut)],
      voiced: s.voiced.filter((t) => t + FRAME > leftEnd),
      lastEnd: s.lastEnd,
      confirmed: true,
      inBurst: s.inBurst,
      burstVoiced: s.burstVoiced.filter((t) => t + FRAME > leftEnd),
      burstLastEnd: s.burstLastEnd,
      lastRequestedSpeechEnd: leftEnd,
    };
  }

  return (audio, score) => {
    const t0 = pos;
    pos += audio.length;
    const voiced = score >= START || (speaking && score >= END);
    speaking = voiced;

    if (voiced && !seg) {
      seg = {
        id: nextPartId++,
        start: t0 - lead.length,
        parts: [lead],
        voiced: [],
        lastEnd: 0,
        confirmed: false,
        inBurst: false,
        burstVoiced: [],
        burstLastEnd: 0,
        lastRequestedSpeechEnd: 0,
      };
    }

    if (seg) seg.parts.push(audio);
    else keepLead(join([lead, audio]));

    if (voiced && seg) {
      if (!seg.confirmed) {
        seg.voiced.push(t0);
        seg.lastEnd = pos;
        if (seg.voiced.length >= MIN_VOICED) openConfirmed(seg);
      } else if (seg.inBurst) {
        seg.voiced.push(t0);
        seg.lastEnd = pos;
        spokenEnd = pos;
      } else {
        // Post-pause burst: wait for MIN_VOICED frames so a click does not extend or re-transcribe.
        seg.burstVoiced.push(t0);
        seg.burstLastEnd = pos;
        if (seg.burstVoiced.length >= MIN_VOICED) {
          seg.inBurst = true;
          seg.voiced.push(...seg.burstVoiced);
          seg.burstVoiced = [];
          seg.lastEnd = pos;
          spokenEnd = pos;
        }
      }
    }

    if (seg && !seg.confirmed && pos - seg.lastEnd >= pause) {
      keepLead(join(seg.parts)); // a click before speech started
      seg = null;
      return;
    }

    if (seg?.confirmed) {
      if (!seg.inBurst && seg.burstVoiced.length > 0 && pos - seg.burstLastEnd >= pause) {
        // A short click after a pause: ignore it without moving lastEnd or spokenEnd.
        seg.burstVoiced = [];
        seg.burstLastEnd = 0;
      }
      if (seg.inBurst && pos - seg.lastEnd >= pause) {
        seg.inBurst = false;
        if (seg.lastEnd > seg.lastRequestedSpeechEnd) emitRequest(seg, false);
      }
      if (seg.lastEnd - seg.start >= MAX_PART) hardCut(seg);
    }

    if (messageOpen && seg?.confirmed && seg.burstVoiced.length === 0 && pos - spokenEnd >= sendAfter) {
      closeMessage(seg);
    }
  };
}
