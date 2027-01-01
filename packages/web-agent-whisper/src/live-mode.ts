import { HIDDEN_PROMPT_TEXT_KEY } from "@cuatoi/web-agent-core";
import type { AttachmentProvider, AttachmentProviderView, ComposerApi, MessagePart } from "@cuatoi/web-agent-core";
import { formatElapsed } from "./audio-utils.js";
import { DEFAULT_LIVE_LABELS, DEFAULT_LIVE_PROMPT } from "./labels.js";
import { createLiveButton, LIVE_PROVIDER_ID } from "./live-button.js";
import { createSegmenter, resolveSegmenterSettings } from "./segmenter.js";
import type { LiveDeps, LiveMessage, LivePart, LiveRequest, LiveRun, LiveState } from "./live.types.js";
import type {
  LiveModeLabels, LiveModeOptions, MicrophoneCapture, SegmentEvent, Segmenter, SpeechFrame,
} from "./types.js";

const RATE = 16000;
const START_SCORE = 0.5; // the segmenter's start score
const END_SCORE = 0.35; // the segmenter's end score, while speech goes on
const RECHECK_MS = 8000; // recheck delay after user typing

/** The stop() of every Live provider on this page that is not off. Starting one stops the others. */
const running = new Set<() => void>();

function createPart(segId: number, start: number): LivePart {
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

export function createLiveMode(options: LiveModeOptions, deps: LiveDeps): AttachmentProvider {
  const labels: LiveModeLabels = { ...DEFAULT_LIVE_LABELS, ...(options.labels ?? {}) };
  // Resolved here, so repeated start() calls do not repeat the sendAfterMs warning.
  const settings = resolveSegmenterSettings({ pauseMs: options.pauseMs, sendAfterMs: options.sendAfterMs });
  const idleMs = options.idleTimeoutMs ?? 300000;
  const prompt = options.prompt ?? DEFAULT_LIVE_PROMPT;
  const pauseSamples = (settings.pauseMs * RATE) / 1000;
  const listeners = new Set<() => void>();
  let state: LiveState = "off";
  let run: LiveRun | null = null; // the current run; null when off
  let current = ""; // the active chat, from onSessionChange
  let composer: ComposerApi | null = null;
  const button = createLiveButton(deps.document, () => void toggle());

  function notify(): void {
    button.paint(state, state === "loading" ? deps.speechPercent() : 0);
    for (const l of [...listeners]) l();
  }

  function setState(next: LiveState): void {
    if (next === state) return;
    state = next;
    notify();
  }

  function isOnForPrompt(): boolean {
    return state === "loading" || state === "silent" || state === "hearing";
  }

  function tooltip(): string {
    if (state === "loading") return labels.loading.replace("{pct}", String(deps.speechPercent()));
    if (state === "silent") return labels.listening;
    if (state === "hearing") return labels.hearing.replace("{time}", run?.shownTime ?? "0:00");
    return labels.start; // off, starting
  }

  async function toggle(): Promise<void> {
    if (deps.dictation.unsupported()) return;
    if (state === "off") await start();
    else stop(); // starting (a second press cancels), loading, silent, hearing
  }

  function armIdle(me: LiveRun): void {
    if (idleMs <= 0) return; // 0 means never
    if (me.idleTimer !== null) clearTimeout(me.idleTimer);
    me.idleTimer = setTimeout(() => {
      if (run === me) stop();
    }, idleMs);
  }

  function cancelRecheck(me: LiveRun): void {
    if (me.recheckTimer !== null) clearTimeout(me.recheckTimer);
    me.recheckTimer = null;
  }

  function scheduleRecheck(me: LiveRun, m: LiveMessage): void {
    cancelRecheck(me); // check again after RECHECK_MS, or at the next speech
    me.recheckTimer = setTimeout(() => {
      me.recheckTimer = null;
      if (run !== me || m.done) return;
      m.waitingRecheck = false;
      trySend(me, m);
    }, RECHECK_MS);
  }

  function hasWork(me: LiveRun, m: LiveMessage): boolean {
    if (me.running && me.running.message === m) return true;
    return m.parts.some((p) => p.pending !== null);
  }

  function allEarlierDone(me: LiveRun, m: LiveMessage): boolean {
    for (const other of me.messages) {
      if (other === m) return true;
      if (!other.done) return false;
    }
    return true;
  }

  function markDone(me: LiveRun, m: LiveMessage): void {
    m.done = true;
    m.waitingRecheck = false;
    for (const segId of m.partBySegId.keys()) me.bySegmentPart.delete(segId);
    while (me.messages.length > 0 && me.messages[0].done) me.messages.shift();
  }

  function trySend(me: LiveRun, m: LiveMessage): void {
    if (run !== me || m.done || !m.closed) return;
    if (hasWork(me, m) || !allEarlierDone(me, m)) return;
    if (!composer) {
      markDone(me, m);
      return;
    }
    const now = composer.getText();
    if (!m.spoken || now.trim() === "" || m.lastFailed) {
      markDone(me, m);
      return;
    }
    if (now !== me.seen) {
      // New speech already opened a later message: merge into it instead of arming a recheck.
      const later = me.messages.find((other) => other !== m && !other.done);
      if (later) {
        later.spoken = true; // the later message sends the typed text together with its own
        markDone(me, m);
        return;
      }
      me.seen = now; // the user is typing
      m.waitingRecheck = true;
      scheduleRecheck(me, m);
      return;
    }
    composer.submit();
    me.seen = composer.getText();
    markDone(me, m);
  }

  function pickNext(me: LiveRun): { message: LiveMessage; part: LivePart; req: LiveRequest } | null {
    for (const m of me.messages) {
      if (m.done) continue;
      for (const p of m.parts) {
        if (p.pending) {
          const req = p.pending;
          p.pending = null;
          return { message: m, part: p, req };
        }
      }
      // Do not advance to a later message while an earlier closed message is still waiting.
      if (m.closed) return null;
    }
    return null;
  }

  function applyResult(
    me: LiveRun,
    m: LiveMessage,
    p: LivePart,
    req: LiveRequest,
    text: string,
  ): void {
    if (!composer) {
      if (text !== "") console.warn("[web-agent-whisper] no composer attached; live transcript dropped");
      return;
    }
    if (p.shown === "") {
      if (text !== "") {
        composer.replaceEnd("", text);
        p.shown = text;
        p.shownEnd = req.end;
        m.spoken = true;
        m.lastFailed = false;
        me.seen = composer.getText();
      } else {
        p.shownEnd = req.end;
      }
      return;
    }
    if (text === "") {
      // Keep the already-shown text; do not wipe it on an empty revision.
      return;
    }
    if (composer.replaceEnd(p.shown, text)) {
      p.shown = text;
      p.shownEnd = req.end;
      m.spoken = true;
      m.lastFailed = false;
      me.seen = composer.getText();
      return;
    }
    // The box no longer ends with p.shown: the user edited the shown text or pressed Send.
    // Keep the user's text, freeze p up to shownEnd, and transcribe only the audio after it.
    const cut = p.shownEnd;
    const queued = p.pending;
    p.pending = null;
    p.final = true;
    const nextReq = queued && queued.speechEnd > cut ? queued : req;
    const sliceFrom = Math.max(0, cut - nextReq.start);
    const remainder = sliceFrom > 0 ? nextReq.audio.slice(sliceFrom) : nextReq.audio;
    if (nextReq.speechEnd > cut && remainder.length > 0) {
      const p2 = createPart(p.segId, cut);
      p2.requestedSpeechEnd = nextReq.speechEnd;
      p2.final = nextReq.final;
      p2.pending = {
        audio: remainder,
        start: cut,
        end: nextReq.end,
        speechEnd: nextReq.speechEnd,
        final: nextReq.final,
      };
      const idx = m.parts.indexOf(p);
      m.parts.splice(idx + 1, 0, p2);
      p.split = { at: cut, next: p2 };
    }
  }

  async function start(): Promise<void> {
    let resolveLoad!: () => void;
    const loadDone = new Promise<void>((resolve) => {
      resolveLoad = resolve;
    });
    const me: LiveRun = {
      sessionId: current, capture: null, detector: null, micOpen: false, unsubs: [],
      messages: [], bySegmentPart: new Map(), running: null, working: false, carriedSpoken: false,
      seen: "", dictationDone: Promise.resolve(), loadDone, resolveLoad,
      remembered: false, picksAtStart: 0,
      voiced: false, hearing: false, silentSamples: 0, hearingSamples: 0, shownTime: "0:00",
      idleTimer: null, recheckTimer: null, observer: null,
    };
    run = me;
    deps.dictation.clearError();
    setState("starting");
    // dictation is recording: finish it as its Stop button does, and keep its text
    if (deps.dictation.isRecording()) me.dictationDone = deps.dictation.finishRecording().catch(() => undefined);
    // Live runs in another panel on the page: stop that one
    for (const other of [...running]) if (other !== stop) other();
    running.add(stop);
    let capture: MicrophoneCapture;
    try {
      capture = await deps.startCapture();
    } catch (e) {
      if (run !== me) {
        me.resolveLoad();
        return; // cancelled during the start: no message
      }
      run = null;
      running.delete(stop);
      me.resolveLoad();
      setState("off");
      // fails: state = off; dictation shows its own microphone error
      deps.dictation.showMicError((e as { code?: string } | null)?.code === "no-mic" ? "no-mic" : "mic-blocked");
      return;
    }
    if (run !== me) {
      me.resolveLoad();
      void capture.stop(); // a press, a chat switch or dispose during the start: release the microphone
      return;
    }
    me.capture = capture;
    me.micOpen = true;
    me.remembered = deps.voice.isOn(me.sessionId);
    me.picksAtStart = deps.voice.picks(me.sessionId);
    deps.voice.setOn(me.sessionId, true); // no system voice: go on
    deps.dictation.setBlocked(true);
    armIdle(me); // the idle time starts at the start of Live
    const observer = deps.createResizeObserver(() => {
      if (run === me && !deps.hasBox(button.root)) stop(); // the panel is hidden or removed
    });
    observer.observe(button.root);
    me.observer = observer;
    const detector = deps.createDetector();
    me.detector = detector;
    const segment = createSegmenter((ev) => onSegmentEvent(me, ev), settings);
    me.unsubs.push(
      detector.onFrame((f) => onFrame(me, segment, f)),
      capture.onSamples((s) => detector.post(s, capture.sampleRate)), // audio is kept while loading
      capture.onError(() => {
        if (run === me) stop(); // the microphone is lost
      }),
      deps.onSpeechProgress(() => {
        if (run === me && state === "loading") notify();
      }),
    );
    setState("loading");
    try {
      await Promise.all([detector.ensureLoaded(), deps.loadSpeech()]); // Silero and Whisper together
    } catch {
      if (run === me) {
        stop();
        deps.dictation.showLoadError(() => void start()); // Retry starts Live again
      }
      me.resolveLoad();
      return;
    }
    if (run !== me) {
      me.resolveLoad();
      return;
    }
    me.resolveLoad();
    me.shownTime = formatElapsed(me.hearingSamples / RATE);
    setState(me.hearing ? "hearing" : "silent");
  }

  function onFrame(me: LiveRun, segment: Segmenter, f: SpeechFrame): void {
    if (run !== me) return;
    segment(f.samples, f.score);
    const voiced = f.score >= START_SCORE || (me.voiced && f.score >= END_SCORE);
    me.voiced = voiced;
    if (voiced) {
      me.silentSamples = 0;
      if (!me.hearing) {
        me.hearing = true;
        me.hearingSamples = 0;
      }
      armIdle(me); // the idle time starts again at the last speech
    } else {
      me.silentSamples += f.samples.length;
      if (me.hearing && me.silentSamples >= pauseSamples) me.hearing = false;
    }
    if (me.hearing) me.hearingSamples += f.samples.length;
    if (state !== "silent" && state !== "hearing") return; // loading keeps its look
    const next: LiveState = me.hearing ? "hearing" : "silent";
    const time = formatElapsed(me.hearingSamples / RATE);
    if (next !== state) {
      me.shownTime = time;
      setState(next);
    } else if (next === "hearing" && time !== me.shownTime) {
      me.shownTime = time; // once a second while hearing
      notify();
    }
  }

  function onSegmentEvent(me: LiveRun, ev: SegmentEvent): void {
    if (run !== me) return;
    if (ev.type === "hearing") {
      cancelRecheck(me);
      for (const old of [...me.messages]) {
        if (old.waitingRecheck) {
          if (old.spoken) me.carriedSpoken = true;
          markDone(me, old);
        }
      }
      return;
    }
    if (ev.type === "request") {
      let m = me.bySegmentPart.get(ev.part);
      if (!m) {
        const last = me.messages[me.messages.length - 1];
        if (last && !last.closed) {
          m = last;
        } else {
          m = {
            parts: [],
            partBySegId: new Map(),
            closed: false,
            done: false,
            spoken: me.carriedSpoken,
            lastFailed: false,
            waitingRecheck: false,
          };
          me.carriedSpoken = false;
          me.messages.push(m);
        }
      }
      let p = m.partBySegId.get(ev.part);
      if (!p) {
        p = createPart(ev.part, ev.start);
        m.parts.push(p);
        m.partBySegId.set(ev.part, p);
        me.bySegmentPart.set(ev.part, m);
      }
      // Follow any edit/Send split chain so new audio lands in the live tail of this part.
      while (p.split) p = p.split.next;
      const sliceFrom = Math.max(0, p.start - ev.start);
      const audio = sliceFrom > 0 ? ev.audio.slice(sliceFrom) : ev.audio;
      if (audio.length === 0 || ev.speechEnd <= p.requestedSpeechEnd) {
        if (ev.final) p.final = true;
        return;
      }
      p.requestedSpeechEnd = ev.speechEnd;
      if (ev.final) p.final = true;
      p.pending = {
        audio,
        start: p.start,
        end: ev.end,
        speechEnd: ev.speechEnd,
        final: p.final,
      };
      void work(me);
      return;
    }
    // close
    const m = me.bySegmentPart.get(ev.part) ?? me.messages.find((other) => !other.closed);
    if (!m) return;
    m.closed = true;
    trySend(me, m);
  }

  // One transcription runs at a time; messages and parts stay in spoken order.
  async function work(me: LiveRun): Promise<void> {
    if (me.working) return;
    me.working = true;
    try {
      await Promise.all([me.dictationDone, me.loadDone]);
      while (run === me) {
        const next = pickNext(me);
        if (!next) break;
        const { message: m, part: p, req } = next;
        me.running = { message: m, part: p, req };
        let text: string;
        try {
          text = await deps.transcribe(req.audio);
        } catch {
          if (run !== me) break; // Live was stopped since: drop it
          me.running = null;
          m.lastFailed = true;
          options.onError?.({ code: "transcribe-failed", message: labels.transcribeFailed });
          if (m.closed && !hasWork(me, m)) markDone(me, m);
          continue;
        }
        if (run !== me) break; // Live was stopped since: drop it
        me.running = null;
        applyResult(me, m, p, req, text);
        trySend(me, m);
      }
    } finally {
      me.working = false;
    }
  }

  function stop(): void {
    const me = run;
    run = null;
    running.delete(stop);
    if (me) {
      if (me.idleTimer !== null) clearTimeout(me.idleTimer);
      cancelRecheck(me);
      me.observer?.disconnect();
      for (const un of me.unsubs) un();
      me.messages.length = 0; // drop open messages, pending requests and any transcript in flight
      me.bySegmentPart.clear();
      me.running = null;
      me.carriedSpoken = false;
      me.resolveLoad();
      me.detector?.dispose(); // stop detection
      void me.capture?.stop(); // release the microphone
      if (me.micOpen) {
        // keep the user's speaker choice; else restore the remembered state
        if (deps.voice.picks(me.sessionId) === me.picksAtStart) deps.voice.setOn(me.sessionId, me.remembered);
        deps.dictation.setBlocked(false); // enable dictation
      }
    }
    setState("off"); // the text in the input box stays
  }

  return {
    id: LIVE_PROVIDER_ID,
    label: labels.start,
    icon: "mic",
    view(): AttachmentProviderView {
      const unsupported = deps.dictation.unsupported();
      if (unsupported) return { label: labels.start, tooltip: unsupported, disabled: true, element: button.root };
      const text = tooltip();
      return { label: text, tooltip: text, active: state !== "off", element: button.root };
    },
    attachComposer(api) {
      composer = api;
    },
    pick: () => toggle(),
    hasPending: () => false,
    onUserPrompt: ({ parts }) => {
      // every message, spoken or typed, while Live is on; nothing while it is off
      if (prompt === "" || !isOnForPrompt()) return undefined;
      const hidden: MessagePart = { type: "text", text: prompt };
      return { parts: [...parts, hidden], meta: { [HIDDEN_PROMPT_TEXT_KEY]: prompt } };
    },
    subscribe(listener) {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
    onSessionChange(sessionId) {
      current = sessionId;
      if (run && sessionId !== run.sessionId) stop(); // another chat becomes active
    },
    dispose() {
      stop();
    },
  };
}
