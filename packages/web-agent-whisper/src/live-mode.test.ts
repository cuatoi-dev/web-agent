import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanTranscript } from "./audio-utils.js";
import { DEFAULT_LIVE_LABELS, DEFAULT_LIVE_PROMPT } from "./labels.js";
import { dictationLinks, voiceLinks } from "./links.js";
import { createLiveMode } from "./live-mode.js";
import { createDictationProvider } from "./provider.js";
import { agentVoice, liveMode, whisperDictation } from "./index.js";
import { createAgentVoice } from "./voice.js";
import { resetSpeechQueue } from "./voice-queue.js";
import type { LiveDeps } from "./live.types.js";
import type {
  AttachmentProvider,
  DictationDeps,
  LiveModeOptions,
  MicrophoneCapture,
  MicrophoneErrorCode,
  Recording,
  SpeechDetector,
  SpeechFrame,
  SpeechSynthesisLike,
  SpeechUtteranceLike,
  SpeechVoiceLike,
  WhisperEngine,
} from "./types.js";

const VOICE_US: SpeechVoiceLike = { name: "English (US)", lang: "en-US", localService: true };
const SPEECH_AUDIO = (): Float32Array => new Float32Array(1600).fill(0.2);

interface Pending<T> {
  promise: Promise<T>;
  resolve: (v: T) => void;
  reject: (e: unknown) => void;
}
function deferred<T>(): Pending<T> {
  let resolve!: (v: T) => void;
  let reject!: (e: unknown) => void;
  const promise = new Promise<T>((a, b) => { resolve = a; reject = b; });
  return { promise, resolve, reject };
}

async function flush(): Promise<void> {
  for (let i = 0; i < 20; i++) await Promise.resolve();
}

const created: AttachmentProvider[] = [];

function setup(
  options: Omit<LiveModeOptions, "dictation" | "voice"> = {},
  over: {
    isSecureContext?: () => boolean;
    noEngine?: boolean;
    deferCapture?: Pending<MicrophoneCapture>;
    deferDetectorLoad?: Pending<void>;
    deferEngineLoad?: Pending<void>;
  } = {},
) {
  let progressListener: ((pct: number) => void) | null = null;
  const engState = { loading: false, pct: 0 };
  const transcribe = vi.fn<[Float32Array], Promise<string>>(() => Promise.resolve("hello"));
  const engineLoad = over.deferEngineLoad
    ? vi.fn(() => over.deferEngineLoad!.promise)
    : vi.fn(() => Promise.resolve());
  const engine: WhisperEngine = {
    ensureLoaded: engineLoad,
    isLoading: () => engState.loading,
    percent: () => engState.pct,
    onProgress: (l) => { progressListener = l; return () => { progressListener = null; }; },
    transcribe,
    dispose: vi.fn(),
  };
  const recStop = vi.fn(() => Promise.resolve(SPEECH_AUDIO()));
  const recDiscard = vi.fn();
  const recording: Recording = { stop: recStop, discard: recDiscard };
  const dictInsertText = vi.fn();
  const dictDeps: DictationDeps = {
    isSecureContext: over.isSecureContext ?? (() => true),
    hasGetUserMedia: () => true,
    hasWasm: () => true,
    getUserMedia: vi.fn(() => Promise.resolve({} as MediaStream)),
    startRecording: vi.fn(() => recording),
    createEngine: vi.fn(() => engine),
    now: () => Date.now(),
    document,
  };
  const dictation = createDictationProvider({}, dictDeps);
  dictation.attachComposer?.({
    insertText: dictInsertText,
    getText: () => "",
    appendText: vi.fn(),
    submit: vi.fn(),
  });
  const slot = dictation.slot?.() as HTMLElement;

  const synthesisListeners = new Set<() => void>();
  const spoken: SpeechUtteranceLike[] = [];
  const synthesis: SpeechSynthesisLike = {
    getVoices: () => [VOICE_US],
    speak: vi.fn((u) => { spoken.push(u); }),
    cancel: vi.fn(),
    addEventListener: (_t, l) => { synthesisListeners.add(l); },
    removeEventListener: (_t, l) => { synthesisListeners.delete(l); },
  };
  const voice = createAgentVoice({}, {
    getSynthesis: () => (over.noEngine ? null : synthesis),
    createUtterance: (text) => ({ text, voice: null, lang: "", rate: 1, pitch: 1, onend: null, onerror: null }),
    documentLang: () => "en-US",
    setTimeout: (fn, ms) => setTimeout(fn, ms),
    clearTimeout: (id) => clearTimeout(id),
  });
  voice.toggle.onSessionChange?.("s1");

  const track = { readyState: "live" as "live" | "ended" };
  let sampleListener: ((s: Float32Array) => void) | null = null;
  let errorListener: ((code: MicrophoneErrorCode) => void) | null = null;
  const captureStop = vi.fn(() => { track.readyState = "ended"; return Promise.resolve(); });
  const capture: MicrophoneCapture = {
    sampleRate: 16000,
    onSamples: (l) => { sampleListener = l; return () => { sampleListener = null; }; },
    onError: (l) => { errorListener = l; return () => { errorListener = null; }; },
    stop: captureStop,
  };
  const startCapture = over.deferCapture
    ? vi.fn(() => over.deferCapture!.promise)
    : vi.fn(() => Promise.resolve(capture));

  let frameListener: ((f: SpeechFrame) => void) | null = null;
  const detectorLoad = over.deferDetectorLoad
    ? vi.fn(() => over.deferDetectorLoad!.promise)
    : vi.fn(() => Promise.resolve());
  const detectorDispose = vi.fn();
  const detector: SpeechDetector = {
    ensureLoaded: detectorLoad,
    post: vi.fn(),
    onFrame: (l) => { frameListener = l; return () => { frameListener = null; }; },
    dispose: detectorDispose,
  };
  const createDetector = vi.fn(() => detector);

  let observerCallback: (() => void) | null = null;
  const observer = {
    observe: vi.fn(),
    disconnect: vi.fn(),
  };
  const hasBox = vi.fn(() => true);

  const dLink = dictationLinks.get(dictation)!;
  const vLink = voiceLinks.get(voice)!;
  const liveDeps: LiveDeps = {
    dictation: dLink,
    voice: vLink,
    startCapture,
    createDetector,
    loadSpeech: () => dLink.engine().ensureLoaded(),
    speechPercent: () => dLink.engine().percent(),
    onSpeechProgress: (l) => dLink.engine().onProgress(l),
    transcribe: async (a) => cleanTranscript(await dLink.engine().transcribe(a)),
    createResizeObserver: (cb) => { observerCallback = cb; return observer; },
    hasBox,
    document,
  };

  const sent: string[] = [];
  const composer = {
    text: "",
    insertText: vi.fn((t: string) => { composer.text = composer.text ? `${composer.text} ${t}` : t; }),
    appendText: vi.fn((t: string) => { composer.text = composer.text ? `${composer.text} ${t}` : t; }),
    getText: () => composer.text,
    submit: vi.fn(() => { sent.push(composer.text); composer.text = ""; }),
  };

  const live = createLiveMode({ dictation, voice, ...options }, liveDeps);
  live.attachComposer?.(composer);
  live.onSessionChange?.("s1");
  created.push(live);

  const btn = () => live.view?.().element as HTMLButtonElement;
  const frame = (score: number, n = 1) => {
    for (let i = 0; i < n; i++) frameListener?.({ samples: new Float32Array(512), score });
  };
  const speak = (ms: number) => frame(0.9, Math.round(ms / 32));
  const quiet = (ms: number) => frame(0, Math.round(ms / 32));

  return {
    live, dictation, voice, slot, btn, composer, sent,
    engine, engState, transcribe, engineLoad, fireProgress: () => progressListener?.(engState.pct),
    dictInsertText, recStop, recDiscard,
    capture, track, startCapture, captureStop,
    fireSamples: (s: Float32Array) => sampleListener?.(s),
    fireCaptureError: (c: MicrophoneErrorCode) => errorListener?.(c),
    detector, createDetector, detectorLoad, detectorDispose,
    observer, hasBox, fireResize: () => observerCallback?.(),
    frame, speak, quiet,
  };
}

beforeEach(() => { vi.useFakeTimers(); });
afterEach(() => {
  while (created.length > 0) created.pop()?.dispose?.();
  vi.useRealTimers();
  vi.restoreAllMocks();
  resetSpeechQueue();
});

describe("liveMode", () => {
  it("1. one press turns on the microphone, the voice and the instructions", async () => {
    const s = setup();
    await s.live.pick();
    await flush();
    expect(s.startCapture).toHaveBeenCalledTimes(1);
    expect(s.voice.isOn("s1")).toBe(true);
    expect(s.dictation.view?.().disabled).toBe(true);
    expect(s.live.view?.().active).toBe(true);
    const out = s.live.onUserPrompt?.({ parts: [{ type: "text", text: "hi" }] } as never) as {
      parts: Array<{ type: string; text?: string }>;
      meta?: Record<string, unknown>;
    };
    expect(out.parts).toHaveLength(2);
    expect(out.parts[1].text).toBe(DEFAULT_LIVE_PROMPT);
    expect(out.meta?.hiddenPromptText).toBe(DEFAULT_LIVE_PROMPT);
  });

  it("2. the next press ends all three", async () => {
    const s = setup();
    await s.live.pick();
    await flush();
    await s.live.pick();
    await flush();
    expect(s.captureStop).toHaveBeenCalledTimes(1);
    expect(s.track.readyState).toBe("ended");
    expect(s.detectorDispose).toHaveBeenCalledTimes(1);
    expect(s.voice.isOn("s1")).toBe(false);
    expect(s.dictation.view?.().disabled).not.toBe(true);
    expect(s.live.onUserPrompt?.({ parts: [{ type: "text", text: "hi" }] } as never)).toBeUndefined();
    expect(s.live.view?.().active).toBe(false);
    expect(s.btn().getAttribute("aria-pressed")).toBe("false");
  });

  it("3. speech then a pause sends one message", async () => {
    const s = setup();
    s.transcribe.mockResolvedValue("check my orders");
    await s.live.pick();
    await flush();
    s.speak(1000);
    s.quiet(8200);
    await flush();
    expect(s.composer.appendText).toHaveBeenCalledTimes(1);
    expect(s.composer.appendText).toHaveBeenCalledWith("check my orders");
    expect(s.composer.submit).toHaveBeenCalledTimes(1);
    expect(s.sent).toEqual(["check my orders"]);
  });

  it("4. two thoughts give two messages in order", async () => {
    const s = setup();
    s.composer.text = "typed T";
    s.composer.submit();
    s.composer.submit.mockClear();
    s.composer.appendText.mockClear();
    s.transcribe.mockResolvedValueOnce("A").mockResolvedValueOnce("B");
    await s.live.pick();
    await flush();
    s.speak(1000);
    s.quiet(8200);
    await flush();
    s.speak(1000);
    s.quiet(8200);
    await flush();
    expect(s.sent).toEqual(["typed T", "A", "B"]);
    expect(s.composer.insertText).not.toHaveBeenCalled();
  });

  it("5. typing during the pause delays the send", async () => {
    const s = setup();
    const d = deferred<string>();
    s.transcribe.mockReturnValueOnce(d.promise);
    await s.live.pick();
    await flush();
    s.speak(1000);
    s.quiet(8200);
    await flush();
    d.resolve("A");
    await flush();
    // Wait: the segment and break already ran; let's delay at a second break via typing before break
    const s2 = setup();
    s2.transcribe.mockResolvedValueOnce("A");
    await s2.live.pick();
    await flush();
    // Produce segment first (3 s speech + 0.5 s pause), then user types, then silence reaches break (8 s)
    s2.speak(3200);
    s2.quiet(600);
    await flush();
    expect(s2.composer.text).toBe("A");
    s2.composer.text += " and more";
    s2.quiet(7600);
    await flush();
    expect(s2.composer.submit).not.toHaveBeenCalled();
    vi.advanceTimersByTime(7999);
    await flush();
    expect(s2.composer.submit).not.toHaveBeenCalled();
    vi.advanceTimersByTime(1);
    await flush();
    expect(s2.composer.submit).toHaveBeenCalledTimes(1);
    expect(s2.sent).toEqual(["A and more"]);
  });

  it("6. new speech cancels the delayed check", async () => {
    const s = setup();
    s.transcribe.mockResolvedValueOnce("A").mockResolvedValueOnce("B");
    await s.live.pick();
    await flush();
    s.speak(3200);
    s.quiet(600);
    await flush();
    s.composer.text += " and more";
    s.quiet(7600);
    await flush();
    expect(s.composer.submit).not.toHaveBeenCalled();
    vi.advanceTimersByTime(2000);
    s.speak(1000);
    vi.advanceTimersByTime(7000);
    await flush();
    expect(s.composer.submit).not.toHaveBeenCalled();
    s.quiet(8200);
    await flush();
    expect(s.composer.submit).toHaveBeenCalledTimes(1);
    expect(s.sent).toEqual(["A and more B"]);
  });

  it("7. only typed text is never sent", async () => {
    const s = setup();
    s.composer.text = "typed";
    s.transcribe.mockResolvedValueOnce("").mockResolvedValueOnce("A");
    await s.live.pick();
    await flush();
    s.speak(1000);
    s.quiet(8200);
    await flush();
    expect(s.composer.appendText).not.toHaveBeenCalled();
    expect(s.composer.submit).not.toHaveBeenCalled();
    expect(s.composer.text).toBe("typed");
    s.speak(1000);
    s.quiet(8200);
    await flush();
    expect(s.sent).toEqual(["typed A"]);
  });

  it("8. Send pressed before the pause", async () => {
    const s = setup();
    s.transcribe.mockResolvedValueOnce("A");
    await s.live.pick();
    await flush();
    s.speak(3200);
    s.quiet(600);
    await flush();
    s.composer.submit(); // user pressed Send
    s.quiet(7600);
    await flush();
    expect(s.composer.submit).toHaveBeenCalledTimes(1);
  });

  it("9. a transcript that arrives after stop is dropped", async () => {
    const s = setup();
    const d = deferred<string>();
    s.transcribe.mockReturnValueOnce(d.promise);
    await s.live.pick();
    await flush();
    s.speak(1000);
    s.quiet(8200);
    await flush();
    await s.live.pick(); // stop
    d.resolve("late");
    await flush();
    expect(s.composer.appendText).not.toHaveBeenCalled();
  });

  it("10. switching chat stops Live", async () => {
    const s = setup();
    const d = deferred<string>();
    s.transcribe.mockReturnValueOnce(d.promise);
    await s.live.pick();
    await flush();
    s.speak(1000);
    s.quiet(8200);
    await flush();
    s.live.onSessionChange?.("s2");
    await flush();
    expect(s.captureStop).toHaveBeenCalledTimes(1);
    expect(s.track.readyState).toBe("ended");
    expect(s.live.view?.().active).toBe(false);
    d.resolve("late");
    await flush();
    expect(s.composer.appendText).not.toHaveBeenCalled();
  });

  it("11. a press during the start releases the microphone", async () => {
    const cap = deferred<MicrophoneCapture>();
    const s = setup({}, { deferCapture: cap });
    const p = s.live.pick();
    await flush();
    expect(s.live.view?.().active).toBe(true);
    await s.live.pick(); // cancel
    expect(s.live.view?.().active).toBe(false);
    cap.resolve(s.capture);
    await p;
    await flush();
    expect(s.captureStop).toHaveBeenCalledTimes(1);
    expect(s.voice.isOn("s1")).toBe(false);
    expect(s.createDetector).not.toHaveBeenCalled();
  });

  it("12. dispose during the start releases the microphone", async () => {
    const cap = deferred<MicrophoneCapture>();
    const s = setup({}, { deferCapture: cap });
    const p = s.live.pick();
    await flush();
    s.live.dispose?.();
    cap.resolve(s.capture);
    await p;
    await flush();
    expect(s.captureStop).toHaveBeenCalledTimes(1);
    expect(s.voice.isOn("s1")).toBe(false);
    expect(s.createDetector).not.toHaveBeenCalled();
  });

  it("13. the panel hidden stops Live", async () => {
    const s = setup();
    await s.live.pick();
    await flush();
    s.hasBox.mockReturnValue(true);
    s.fireResize();
    expect(s.live.view?.().active).toBe(true);
    s.hasBox.mockReturnValue(false);
    s.fireResize();
    expect(s.live.view?.().active).toBe(false);
    expect(s.captureStop).toHaveBeenCalledTimes(1);
  });

  it("14. starting Live in one panel stops the other", async () => {
    const a = setup();
    await a.live.pick();
    await flush();
    expect(a.live.view?.().active).toBe(true);
    const capB = deferred<MicrophoneCapture>();
    const b = setup({}, { deferCapture: capB });
    const pB = b.live.pick();
    await flush();
    expect(a.captureStop).toHaveBeenCalledTimes(1);
    expect(a.live.view?.().active).toBe(false);
    capB.resolve(b.capture);
    await pB;
    await flush();
    expect(b.live.view?.().active).toBe(true);
  });

  it("15. the speaker returns to its earlier state", async () => {
    const s = setup();
    expect(s.voice.isOn("s1")).toBe(false);
    await s.live.pick();
    await flush();
    expect(s.voice.isOn("s1")).toBe(true);
    await s.live.pick();
    expect(s.voice.isOn("s1")).toBe(false);

    s.voice.setOn("s1", true);
    await s.live.pick();
    await flush();
    expect(s.voice.isOn("s1")).toBe(true);
    await s.live.pick();
    expect(s.voice.isOn("s1")).toBe(true);
  });

  it("16. the user's speaker choice during Live is kept", async () => {
    const s = setup();
    await s.live.pick();
    await flush();
    void s.voice.toggle.pick(); // off
    expect(s.voice.isOn("s1")).toBe(false);
    await s.live.pick(); // stop Live
    expect(s.voice.isOn("s1")).toBe(false);

    s.voice.setOn("s1", false);
    await s.live.pick();
    await flush();
    void s.voice.toggle.pick(); // off
    void s.voice.toggle.pick(); // on
    await s.live.pick(); // stop Live
    expect(s.voice.isOn("s1")).toBe(true);
  });

  it("17. microphone denied and no microphone", async () => {
    const s = setup();
    s.startCapture.mockRejectedValueOnce({ code: "mic-blocked" });
    await s.live.pick();
    await flush();
    expect(s.live.view?.().active).toBe(false);
    expect(s.slot.textContent).toContain("Microphone access is blocked.");
    expect(s.voice.isOn("s1")).toBe(false);
    expect(s.dictation.view?.().disabled).not.toBe(true);

    s.startCapture.mockRejectedValueOnce({ code: "no-mic" });
    await s.live.pick();
    await flush();
    expect(s.slot.textContent).toContain("No microphone found.");
  });

  it("18. model missing shows Retry which starts Live again", async () => {
    const s = setup();
    s.detectorLoad.mockRejectedValueOnce(new Error("404"));
    await s.live.pick();
    await flush();
    expect(s.live.view?.().active).toBe(false);
    expect(s.captureStop).toHaveBeenCalledTimes(1);
    expect(s.slot.textContent).toContain("Speech model failed to load.");
    const retry = s.slot.querySelector("wa-button.wa-dictation-retry");
    expect(retry).not.toBeNull();
    retry!.dispatchEvent(new CustomEvent("press"));
    await flush();
    expect(s.startCapture).toHaveBeenCalledTimes(2);
    expect(s.btn().getAttribute("data-state")).toBe("silent");

    const s2 = setup();
    s2.engineLoad.mockRejectedValueOnce(new Error("404"));
    await s2.live.pick();
    await flush();
    expect(s2.live.view?.().active).toBe(false);
    expect(s2.slot.textContent).toContain("Speech model failed to load.");
    const retry2 = s2.slot.querySelector("wa-button.wa-dictation-retry");
    retry2!.dispatchEvent(new CustomEvent("press"));
    await flush();
    expect(s2.startCapture).toHaveBeenCalledTimes(2);
    expect(s2.btn().getAttribute("data-state")).toBe("silent");
  });

  it("19. no system voice", async () => {
    const s = setup({}, { noEngine: true });
    await s.live.pick();
    await flush();
    expect(s.btn().getAttribute("data-state")).toBe("silent");
    expect(s.voice.isOn("s1")).toBe(true);
    const res = await s.voice.sayTool.execute({ text: "hi" }, { app: {}, signal: new AbortController().signal, sessionId: "s1" });
    expect(res).toEqual({ content: "Speech is not available on this computer.", isError: true });
  });

  it("20. idleTimeoutMs 3000 stops Live after silence and resets on speech", async () => {
    const s = setup({ idleTimeoutMs: 3000 });
    await s.live.pick();
    await flush();
    vi.advanceTimersByTime(2999);
    expect(s.live.view?.().active).toBe(true);
    vi.advanceTimersByTime(1);
    expect(s.live.view?.().active).toBe(false);
    expect(s.captureStop).toHaveBeenCalledTimes(1);

    const s2 = setup({ idleTimeoutMs: 3000 });
    await s2.live.pick();
    await flush();
    vi.advanceTimersByTime(2000);
    s2.frame(0.9, 1);
    vi.advanceTimersByTime(2999);
    expect(s2.live.view?.().active).toBe(true);
    vi.advanceTimersByTime(1);
    expect(s2.live.view?.().active).toBe(false);
  });

  it("21. idleTimeoutMs 0 never stops Live", async () => {
    const s = setup({ idleTimeoutMs: 0 });
    await s.live.pick();
    await flush();
    vi.advanceTimersByTime(30000);
    expect(s.live.view?.().active).toBe(true);
  });

  it("22. a transcribe error goes to onError and the next segment still works", async () => {
    const onError = vi.fn();
    const s = setup({ onError });
    s.transcribe.mockRejectedValueOnce(new Error("boom")).mockResolvedValueOnce("B");
    await s.live.pick();
    await flush();
    s.speak(1000);
    s.quiet(8200);
    await flush();
    expect(onError).toHaveBeenCalledTimes(1);
    expect(onError).toHaveBeenCalledWith({ code: "transcribe-failed", message: DEFAULT_LIVE_LABELS.transcribeFailed });
    s.speak(1000);
    s.quiet(8200);
    await flush();
    expect(s.composer.appendText).toHaveBeenCalledWith("B");
  });

  it("23. dictation's text comes first", async () => {
    const order: string[] = [];
    const s = setup();
    s.dictInsertText.mockImplementation(() => { order.push("dictation"); });
    s.composer.appendText.mockImplementation(() => { order.push("live"); });
    s.transcribe.mockResolvedValueOnce("dictated").mockResolvedValueOnce("spoken");
    await s.dictation.pick(); // dictation starts recording
    await flush();
    await s.live.pick(); // Live finishes dictation, then starts
    await flush();
    s.speak(1000);
    s.quiet(8200);
    await flush();
    expect(order).toEqual(["dictation", "live"]);
  });

  it("24. unsupported dictation disables Live", async () => {
    const s = setup({}, { isSecureContext: () => false });
    expect(s.live.view?.()).toMatchObject({
      disabled: true,
      tooltip: "Dictation needs an HTTPS page",
    });
    await s.live.pick();
    expect(s.startCapture).not.toHaveBeenCalled();
  });

  it("25. hearing and silent follow the frame scores", async () => {
    const s = setup();
    const listener = vi.fn();
    s.live.subscribe?.(listener);
    await s.live.pick();
    await flush();
    listener.mockClear();
    s.speak(100);
    expect(s.btn().getAttribute("data-state")).toBe("hearing");
    s.quiet(480);
    expect(s.btn().getAttribute("data-state")).toBe("hearing");
    s.quiet(64);
    expect(s.btn().getAttribute("data-state")).toBe("silent");
    listener.mockClear();
    s.speak(2100);
    expect(s.live.view?.().tooltip).toContain("0:02");
    // 1 transition to hearing + 0:01 + 0:02 = 3 notifications (not 66 frames)
    expect(listener.mock.calls.length).toBeLessThanOrEqual(4);
  });

  it("26. loading keeps its look", async () => {
    const det = deferred<void>();
    const s = setup({}, { deferDetectorLoad: det });
    const p = s.live.pick();
    await flush();
    expect(s.btn().getAttribute("data-state")).toBe("loading");
    s.speak(200);
    expect(s.btn().getAttribute("data-state")).toBe("loading");
    det.resolve();
    await p;
    await flush();
    expect(s.btn().getAttribute("data-state")).toBe("hearing");
  });

  it("27. prompt option", async () => {
    const s = setup({ prompt: "Speak French" });
    await s.live.pick();
    await flush();
    const out = s.live.onUserPrompt?.({ parts: [{ type: "text", text: "hi" }] } as never) as {
      parts: Array<{ type: string; text?: string }>;
      meta?: Record<string, unknown>;
    };
    expect(out.parts[1].text).toBe("Speak French");
    expect(out.meta?.hiddenPromptText).toBe("Speak French");

    const empty = setup({ prompt: "" });
    await empty.live.pick();
    await flush();
    expect(empty.live.onUserPrompt?.({ parts: [{ type: "text", text: "hi" }] } as never)).toBeUndefined();
  });

  it("28. liveMode rejects foreign objects", () => {
    expect(() => liveMode({ dictation: {} as never, voice: agentVoice() })).toThrow(TypeError);
    expect(() => liveMode({ dictation: whisperDictation(), voice: {} as never })).toThrow(TypeError);
    const live = liveMode({ dictation: whisperDictation(), voice: agentVoice() });
    expect(live.id).toBe("live-mode");
    created.push(live);
  });
});
