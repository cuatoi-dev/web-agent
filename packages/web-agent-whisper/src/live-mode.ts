import { HIDDEN_PROMPT_TEXT_KEY } from "@cuatoi/web-agent-core";
import type { AttachmentProvider, AttachmentProviderView, ComposerApi, MessagePart } from "@cuatoi/web-agent-core";
import { formatElapsed } from "./audio-utils.js";
import { DEFAULT_LIVE_LABELS, DEFAULT_LIVE_PROMPT } from "./labels.js";
import { createLiveButton, LIVE_PROVIDER_ID } from "./live-button.js";
import { createSegmenter } from "./segmenter.js";
import type { LiveDeps, LiveRun, LiveState } from "./live.types.js";
import type {
  LiveModeLabels, LiveModeOptions, MicrophoneCapture, SegmentEvent, Segmenter, SpeechFrame,
} from "./types.js";

const RATE = 16000;
const START_SCORE = 0.5; // the segmenter's start score
const END_SCORE = 0.35; // the segmenter's end score, while speech goes on

/** The stop() of every Live provider on this page that is not off. Starting one stops the others. */
const running = new Set<() => void>();

export function createLiveMode(options: LiveModeOptions, deps: LiveDeps): AttachmentProvider {
  const labels: LiveModeLabels = { ...DEFAULT_LIVE_LABELS, ...(options.labels ?? {}) };
  const settings = {
    minSegmentMs: options.minSegmentMs ?? 3000,
    pauseMs: options.pauseMs ?? 500,
    maxSegmentMs: options.maxSegmentMs ?? 8000,
  };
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

  function scheduleRecheck(me: LiveRun): void {
    // "check again after maxSegmentMs, unless new speech comes first"
    cancelRecheck(me);
    me.recheckTimer = setTimeout(() => {
      me.recheckTimer = null;
      if (run !== me) return;
      me.queue.push({ kind: "break" });
      void work(me);
    }, settings.maxSegmentMs);
  }

  async function start(): Promise<void> {
    const me: LiveRun = {
      sessionId: current, capture: null, detector: null, micOpen: false, unsubs: [], queue: [], working: false,
      spoken: false, seen: "", dictationDone: Promise.resolve(), remembered: false, picksAtStart: 0,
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
      if (run !== me) return; // cancelled during the start: no message
      run = null;
      running.delete(stop);
      setState("off");
      // fails: state = off; dictation shows its own microphone error
      deps.dictation.showMicError((e as { code?: string } | null)?.code === "no-mic" ? "no-mic" : "mic-blocked");
      return;
    }
    if (run !== me) {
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
      if (run !== me) return;
      stop();
      deps.dictation.showLoadError(() => void start()); // Retry starts Live again
      return;
    }
    if (run !== me) return;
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
      cancelRecheck(me); // new speech comes first
      return;
    }
    if (ev.type === "segment") {
      cancelRecheck(me);
      me.queue.push({ kind: "segment", audio: ev.audio });
    } else {
      me.queue.push({ kind: "break" });
    }
    void work(me);
  }

  // queue = SEGMENT and BREAK items, in spoken order; one worker takes one at a time
  async function work(me: LiveRun): Promise<void> {
    if (me.working) return;
    me.working = true;
    await me.dictationDone;
    while (run === me && me.queue.length > 0) {
      const item = me.queue[0];
      me.queue.shift();
      if (item.kind === "segment") {
        let text: string;
        try {
          text = await deps.transcribe(item.audio);
        } catch {
          if (run !== me) break; // Live was stopped since: drop it
          options.onError?.({ code: "transcribe-failed", message: labels.transcribeFailed });
          continue;
        }
        if (run !== me) break; // Live was stopped since: drop it
        if (text === "") continue;
        if (!composer) {
          console.warn("[web-agent-whisper] no composer attached; live transcript dropped");
          continue;
        }
        composer.appendText(text);
        me.spoken = true;
        me.seen = composer.getText();
        continue;
      }
      // BREAK
      if (!composer) continue;
      const now = composer.getText();
      if (!me.spoken || now.trim() === "") {
        me.spoken = false;
        continue;
      }
      if (now !== me.seen) {
        me.seen = now; // the user is typing
        scheduleRecheck(me);
        continue;
      }
      composer.submit();
      me.spoken = false;
    }
    me.working = false;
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
      me.queue.length = 0; // drop the open segment, the queue and any transcript that is still running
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
