import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createDictationProvider } from "./provider.js";
import { dictationLinks } from "./links.js";
import type { SpeechChoice } from "./speech.types.js";
import type { DictationDeps, Recording, WhisperDictationOptions, WhisperEngine } from "./types.js";

const SPEECH = (): Float32Array => new Float32Array(1600).fill(0.2);
const SILENCE = (): Float32Array => new Float32Array(1600);

function domError(name: string): Error {
  return Object.assign(new Error("x"), { name });
}

interface Pending<T> { promise: Promise<T>; resolve: (v: T) => void; reject: (e: unknown) => void }
function deferred<T>(): Pending<T> {
  let resolve!: (v: T) => void;
  let reject!: (e: unknown) => void;
  const promise = new Promise<T>((a, b) => { resolve = a; reject = b; });
  return { promise, resolve, reject };
}

async function flush(): Promise<void> {
  for (let i = 0; i < 10; i++) await Promise.resolve();
}

function setup(options: WhisperDictationOptions = {}, over: Partial<DictationDeps> = {}) {
  let progressListener: ((pct: number) => void) | null = null;
  const state = { loading: false, starting: false, pct: 0 };
  const transcribe = vi.fn<[Float32Array], Promise<string>>(() => Promise.resolve("hello"));
  const ensureLoaded = vi.fn(() => new Promise<void>(() => undefined));
  const engineDispose = vi.fn();
  const engine: WhisperEngine = {
    ensureLoaded,
    isLoading: () => state.loading,
    isStarting: () => state.starting,
    percent: () => state.pct,
    onProgress: (l) => { progressListener = l; return () => { progressListener = null; }; },
    transcribe,
    dispose: engineDispose,
  };
  const audio = { current: SPEECH() };
  const stop = vi.fn(() => Promise.resolve(audio.current));
  const discard = vi.fn();
  const recording: Recording = { stop, discard };
  const getUserMedia = vi.fn(() => Promise.resolve({} as MediaStream));
  const createEngine = vi.fn(() => engine);
  const deps: DictationDeps = {
    isSecureContext: () => true,
    hasGetUserMedia: () => true,
    hasWasm: () => true,
    getUserMedia,
    startRecording: vi.fn(() => recording),
    createEngine,
    readManifest: vi.fn(() => Promise.resolve(null)),
    documentLang: () => "",
    now: () => Date.now(),
    document,
    ...over,
  };
  const provider = createDictationProvider(options, deps);
  const insertText = vi.fn();
  const getText = vi.fn(() => "");
  const appendText = vi.fn();
  const replaceEnd = vi.fn(() => true);
  const submit = vi.fn();
  provider.attachComposer?.({ insertText, getText, appendText, replaceEnd, submit });
  const slot = provider.slot?.() as HTMLElement;
  return {
    provider, slot, engine, recording, stop, discard, ensureLoaded, engineDispose, audio, getUserMedia, createEngine, transcribe, insertText, state,
    fireProgress: () => progressListener?.(state.pct),
    text: () => slot.textContent ?? "",
  };
}

beforeEach(() => { vi.useFakeTimers(); });
afterEach(() => { vi.useRealTimers(); vi.restoreAllMocks(); });

describe("dictation provider", () => {
  it("is idle with a mic and never pending", () => {
    const s = setup();
    expect(s.provider.view()).toEqual({ icon: "mic", label: "Dictate", tooltip: "Dictate" });
    expect(s.provider.id).toBe("whisper-dictation");
    expect(s.provider.hasPending()).toBe(false);
    expect(s.provider.onUserPrompt?.({} as never)).toBeUndefined();
  });

  it("is disabled on a non-secure page and does not touch the mic", async () => {
    const s = setup({}, { isSecureContext: () => false });
    expect(s.provider.view()).toEqual({
      icon: "mic", label: "Dictate", disabled: true, tooltip: "Dictation needs an HTTPS page",
    });
    await s.provider.pick();
    expect(s.getUserMedia).not.toHaveBeenCalled();
  });

  it("names the missing capability, HTTPS first", () => {
    expect(setup({}, { hasGetUserMedia: () => false }).provider.view().tooltip)
      .toBe("Dictation needs a browser with microphone access");
    expect(setup({}, { hasWasm: () => false }).provider.view().tooltip)
      .toBe("Dictation needs a browser with WebAssembly");
    expect(setup({}, { isSecureContext: () => false, hasGetUserMedia: () => false, hasWasm: () => false })
      .provider.view().tooltip).toBe("Dictation needs an HTTPS page");
  });

  it("starts listening: stop button, 0:00 timer, dot, red button style, engine load", async () => {
    const s = setup();
    const listener = vi.fn();
    s.provider.subscribe?.(listener);
    await s.provider.pick();
    expect(s.getUserMedia).toHaveBeenCalledTimes(1);
    expect(s.provider.view().icon).toBe("stop");
    expect(s.provider.view().label).toBe("Stop dictation");
    expect(s.slot.getAttribute("data-state")).toBe("listening");
    expect(s.text()).toContain("0:00");
    expect(s.text()).toContain("Listening...");
    expect(s.slot.querySelector(".wa-dictation-dot")).not.toBeNull();
    expect(s.ensureLoaded).toHaveBeenCalledTimes(1);
    expect(listener).toHaveBeenCalled();
    const styles = Array.from(s.slot.querySelectorAll("style")).map((x) => x.textContent ?? "").join("\n");
    expect(styles).toContain('data-attachment-provider="whisper-dictation"');
    expect(styles).toContain("--wa-action-color-error");
  });

  it("advances the timer", async () => {
    const s = setup();
    await s.provider.pick();
    vi.advanceTimersByTime(7000);
    expect(s.text()).toContain("0:07");
  });

  it("shows model loading progress while listening", async () => {
    const s = setup();
    await s.provider.pick();
    s.state.loading = true;
    s.state.pct = 62;
    s.fireProgress();
    expect(s.text()).toContain("Loading speech model 62%");
  });

  it("stops and inserts the trimmed transcript without a leading space", async () => {
    const s = setup();
    s.transcribe.mockResolvedValue(" check customer 1042 ");
    await s.provider.pick();
    await s.provider.pick();
    expect(s.insertText).toHaveBeenCalledTimes(1);
    expect(s.insertText).toHaveBeenCalledWith("check customer 1042");
    expect(s.provider.view().icon).toBe("mic");
    expect(s.slot.getAttribute("data-state")).toBe("idle");
    expect(s.stop).toHaveBeenCalledTimes(1);
    const buttonStyle = s.slot.querySelectorAll("style")[1];
    expect(buttonStyle?.textContent).toBe("");
  });

  it("after the download the line says Starting speech model...", async () => {
    const s = setup();
    const d = deferred<string>();
    s.transcribe.mockReturnValue(d.promise);
    await s.provider.pick();
    const stopping = s.provider.pick();
    await flush();
    s.state.loading = true;
    s.state.starting = true;
    s.fireProgress();
    expect(s.text()).toContain("Starting speech model...");
    d.resolve("done");
    await stopping;
  });

  it("while transcribing the microphone is Stop; a press makes it ready at once and no late text appears", async () => {
    const s = setup();
    const d = deferred<string>();
    s.transcribe.mockReturnValue(d.promise);
    await s.provider.pick();
    const stopping = s.provider.pick(); // resolves only after transcription ends
    await flush();
    expect(s.provider.view()).toMatchObject({ icon: "stop", active: true });
    expect(s.provider.view().disabled).toBeUndefined();
    expect(s.text()).toContain("Transcribing...");
    s.state.loading = true;
    s.state.pct = 40;
    s.fireProgress();
    expect(s.text()).toContain("Loading speech model 40%");
    s.state.loading = false;
    await s.provider.pick(); // cancel
    expect(s.provider.view().icon).toBe("mic");
    expect(s.provider.view().disabled).toBeUndefined();
    expect(s.engineDispose).toHaveBeenCalledTimes(1);
    d.resolve("hello");
    await stopping;
    expect(s.insertText).not.toHaveBeenCalled();
  });

  it("Escape while transcribing cancels the same way; a late load error shows no error line", async () => {
    const onError = vi.fn();
    const s = setup({ onError });
    const d = deferred<string>();
    s.transcribe.mockReturnValue(d.promise);
    await s.provider.pick();
    const stopping = s.provider.pick();
    await flush();
    document.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
    expect(s.provider.view().icon).toBe("mic");
    expect(s.provider.view().disabled).toBeUndefined();
    d.reject(Object.assign(new Error("boom"), { kind: "load" }));
    await stopping;
    expect(onError).not.toHaveBeenCalled();
    expect(s.slot.getAttribute("data-state")).toBe("idle");
  });

  it("discards on Escape even when the panel stops keydown bubbling", async () => {
    const s = setup();
    await s.provider.pick();
    const child = document.createElement("div");
    child.addEventListener("keydown", (e) => e.stopPropagation());
    document.body.append(child);
    child.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
    expect(s.discard).toHaveBeenCalledTimes(1);
    expect(s.stop).not.toHaveBeenCalled();
    expect(s.transcribe).not.toHaveBeenCalled();
    expect(s.insertText).not.toHaveBeenCalled();
    expect(s.provider.view().icon).toBe("mic");
    child.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
    expect(s.discard).toHaveBeenCalledTimes(1);
    child.remove();
  });

  it("stops by itself at maxSeconds", async () => {
    const s = setup({ maxSeconds: 3 });
    await s.provider.pick();
    vi.advanceTimersByTime(3000);
    await flush();
    expect(s.stop).toHaveBeenCalledTimes(1);
    expect(s.transcribe).toHaveBeenCalledTimes(1);
  });

  it("shows 'mic blocked' with help and calls onError", async () => {
    const onError = vi.fn();
    const s = setup({ onError }, { getUserMedia: vi.fn(() => Promise.reject(domError("NotAllowedError"))) });
    await s.provider.pick();
    expect(s.slot.getAttribute("data-state")).toBe("error");
    expect(s.text()).toContain("Microphone access is blocked.");
    const help = s.slot.querySelector(".wa-dictation-help");
    expect(help?.firstChild?.textContent).toBe("?");
    expect(help?.querySelector("[role=tooltip]")?.textContent).toContain("site settings");
    expect(onError).toHaveBeenCalledTimes(1);
    expect(onError).toHaveBeenCalledWith({ code: "mic-blocked", message: "Microphone access is blocked." });
    expect(s.slot.querySelector(".wa-dictation-retry")).toBeNull();
    expect(s.provider.view().icon).toBe("mic");
  });

  it("shows 'no mic' and one error at a time", async () => {
    const onError = vi.fn();
    const gum = vi.fn<[], Promise<MediaStream>>()
      .mockRejectedValueOnce(domError("NotAllowedError"))
      .mockRejectedValueOnce(domError("NotFoundError"));
    const s = setup({ onError }, { getUserMedia: gum });
    await s.provider.pick();
    await s.provider.pick();
    expect(s.slot.querySelectorAll(".wa-dictation-msg")).toHaveLength(1);
    expect(s.text()).toContain("No microphone found.");
    expect(onError).toHaveBeenLastCalledWith({ code: "no-mic", message: "No microphone found." });
  });

  it("reports silence without running the model", async () => {
    const onError = vi.fn();
    const s = setup({ onError });
    s.audio.current = SILENCE();
    await s.provider.pick();
    await s.provider.pick();
    expect(s.transcribe).not.toHaveBeenCalled();
    expect(s.text()).toContain("No speech heard.");
    expect(onError).toHaveBeenCalledWith({ code: "no-speech", message: "No speech heard." });
  });

  it("treats a bracket-only transcript as no speech", async () => {
    const s = setup();
    s.transcribe.mockResolvedValue("[BLANK_AUDIO]");
    await s.provider.pick();
    await s.provider.pick();
    expect(s.text()).toContain("No speech heard.");
    expect(s.insertText).not.toHaveBeenCalled();
  });

  it("keeps the recording on a load failure and Retry transcribes it again", async () => {
    const onError = vi.fn();
    const s = setup({ onError });
    s.transcribe.mockRejectedValueOnce(Object.assign(new Error("Could not locate file"), { kind: "load" }));
    await s.provider.pick();
    await s.provider.pick();
    expect(s.text()).toContain("Speech model failed to load.");
    const retry = s.slot.querySelector(".wa-dictation-retry");
    expect(retry).not.toBeNull();
    expect(onError).toHaveBeenCalledWith({ code: "model-load", message: "Speech model failed to load." });
    const first = Array.from(s.transcribe.mock.calls[0][0]);
    s.transcribe.mockResolvedValueOnce("hello");
    retry!.dispatchEvent(new CustomEvent("press"));
    await flush();
    expect(s.transcribe).toHaveBeenCalledTimes(2);
    expect(Array.from(s.transcribe.mock.calls[1][0])).toEqual(first);
    expect(s.getUserMedia).toHaveBeenCalledTimes(1);
    expect(s.insertText).toHaveBeenCalledWith("hello");
    expect(s.slot.getAttribute("data-state")).toBe("idle");
  });

  it("treats an inference failure like a load failure", async () => {
    const onError = vi.fn();
    const s = setup({ onError });
    s.transcribe.mockRejectedValueOnce(Object.assign(new Error("oom"), { kind: "infer" }));
    await s.provider.pick();
    await s.provider.pick();
    expect(s.slot.querySelector(".wa-dictation-retry")).not.toBeNull();
    expect(onError).toHaveBeenCalledWith(expect.objectContaining({ code: "model-load" }));
  });

  it("clears an error when a new press succeeds", async () => {
    const gum = vi.fn<[], Promise<MediaStream>>()
      .mockRejectedValueOnce(domError("NotAllowedError"))
      .mockResolvedValue({} as MediaStream);
    const s = setup({}, { getUserMedia: gum });
    await s.provider.pick();
    await s.provider.pick();
    expect(s.slot.getAttribute("data-state")).toBe("listening");
    expect(s.slot.querySelector(".wa-dictation-msg")).toBeNull();
  });

  it("replaces only the labels given", async () => {
    const s = setup({ labels: { dictate: "Dicter", listening: "Écoute..." } });
    expect(s.provider.view().label).toBe("Dicter");
    await s.provider.pick();
    expect(s.text()).toContain("Écoute...");
    expect(s.provider.view().label).toBe("Stop dictation");
  });

  it("builds folder URLs from the options", () => {
    const origin = new URL(document.baseURI).origin;
    const a = setup();
    expect(a.createEngine).not.toHaveBeenCalled();
    const run = async (opts: WhisperDictationOptions) => {
      const s = setup(opts);
      await s.provider.pick();
      await flush();
      const [choice] = s.createEngine.mock.calls[0] as unknown as [SpeechChoice];
      return [choice.modelUrl, choice.wasmUrl];
    };
    return Promise.all([
      run({}).then((c) => expect(c).toEqual([origin + "/web-agent-whisper/models/", origin + "/web-agent-whisper/ort/"])),
      run({ baseUrl: "https://cdn.test/w/" }).then((c) => expect(c).toEqual(["https://cdn.test/w/models/", "https://cdn.test/w/ort/"])),
      run({ modelUrl: "/m" }).then((c) => expect(c).toEqual([origin + "/m/", origin + "/web-agent-whisper/ort/"])),
    ]);
  });

  it("forwards options.language to createEngine", async () => {
    const s = setup({ language: "fr" });
    await s.provider.pick();
    await flush();
    expect(s.createEngine).toHaveBeenCalledWith(expect.objectContaining({
      modelUrl: expect.stringContaining("/web-agent-whisper/models/"),
      wasmUrl: expect.stringContaining("/web-agent-whisper/ort/"),
      language: "fr",
      model: null, // no models.json: today's Whisper engine
    }));
  });

  it("warns and does not throw when no composer is attached", async () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => undefined);
    const deps = setup();
    const bare = createDictationProvider({}, {
      isSecureContext: () => true, hasGetUserMedia: () => true, hasWasm: () => true,
      getUserMedia: () => Promise.resolve({} as MediaStream),
      startRecording: () => deps.recording,
      createEngine: () => deps.engine,
      readManifest: () => Promise.resolve(null),
      documentLang: () => "",
      now: () => Date.now(),
      document,
    });
    deps.transcribe.mockResolvedValue("hi");
    await bare.pick();
    await bare.pick();
    expect(warn).toHaveBeenCalledTimes(1);
    expect(String(warn.mock.calls[0][0])).toContain("no composer attached");
  });

  it("dispose releases the recording, engine, escape listener and timers", async () => {
    const s = setup();
    await s.provider.pick();
    s.provider.dispose?.();
    expect(s.discard).toHaveBeenCalled();
    expect(s.engineDispose).toHaveBeenCalled();
    expect(vi.getTimerCount()).toBe(0);
    document.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape" }));
    expect(s.discard).toHaveBeenCalledTimes(1);
  });

  it("returns the same slot element every time", () => {
    const s = setup();
    expect(s.provider.slot?.()).toBe(s.provider.slot?.());
  });
});

describe("dictation provider view().active", () => {
  it("is undefined when idle", () => {
    const s = setup();
    expect(s.provider.view().active).toBeUndefined();
  });

  it("is undefined when unsupported", () => {
    const s = setup({}, { isSecureContext: () => false });
    expect(s.provider.view().active).toBeUndefined();
  });

  it("is undefined after an error", async () => {
    const s = setup({}, { getUserMedia: vi.fn(() => Promise.reject(domError("NotAllowedError"))) });
    await s.provider.pick();
    expect(s.slot.getAttribute("data-state")).toBe("error");
    expect(s.provider.view().active).toBeUndefined();
  });

  it("is true while getUserMedia is pending", async () => {
    const d = deferred<MediaStream>();
    const s = setup({}, { getUserMedia: vi.fn(() => d.promise) });
    const starting = s.provider.pick();
    await flush();
    expect(s.provider.view().active).toBe(true);
    d.resolve({} as MediaStream);
    await starting;
    s.provider.dispose?.();
  });

  it("is true while listening, including while the engine reports loading", async () => {
    const s = setup();
    await s.provider.pick();
    expect(s.provider.view().active).toBe(true);
    s.state.loading = true;
    s.state.pct = 50;
    s.fireProgress();
    expect(s.provider.view().active).toBe(true);
    s.provider.dispose?.();
  });

  it("is true while transcribing, including while the engine reports loading", async () => {
    const s = setup();
    const d = deferred<string>();
    s.transcribe.mockReturnValue(d.promise);
    await s.provider.pick();
    const stopping = s.provider.pick();
    await flush();
    expect(s.provider.view().active).toBe(true);
    expect(s.provider.view().icon).toBe("stop");
    expect(s.provider.view().disabled).toBeUndefined();
    s.state.loading = true;
    s.state.pct = 40;
    s.fireProgress();
    expect(s.provider.view().active).toBe(true);
    d.resolve("done");
    await stopping;
  });

  it("returns to undefined after transcription finishes", async () => {
    const s = setup();
    s.transcribe.mockResolvedValue("hello");
    await s.provider.pick();
    await s.provider.pick();
    expect(s.provider.view().active).toBeUndefined();
  });

  it("returns to undefined after Escape discards the recording", async () => {
    const s = setup();
    await s.provider.pick();
    expect(s.provider.view().active).toBe(true);
    document.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape" }));
    expect(s.provider.view().active).toBeUndefined();
  });
});

describe("dictation link", () => {
  it("setBlocked disables the button and prevents pick()", async () => {
    const s = setup();
    const link = dictationLinks.get(s.provider)!;
    link.setBlocked(true);
    expect(s.provider.view()).toEqual({ icon: "mic", label: "Dictate", disabled: true, tooltip: "Dictate" });
    await s.provider.pick();
    expect(s.getUserMedia).not.toHaveBeenCalled();
    link.setBlocked(false);
    expect(s.provider.view()).toEqual({ icon: "mic", label: "Dictate", tooltip: "Dictate" });
  });

  it("isRecording and finishRecording insert the transcript", async () => {
    const s = setup();
    const link = dictationLinks.get(s.provider)!;
    s.transcribe.mockResolvedValue("dictated words");
    expect(link.isRecording()).toBe(false);
    await s.provider.pick();
    expect(link.isRecording()).toBe(true);
    await link.finishRecording();
    expect(s.insertText).toHaveBeenCalledWith("dictated words");
    expect(link.isRecording()).toBe(false);
  });

  it("showMicError keeps a running transcription active", async () => {
    const s = setup();
    const link = dictationLinks.get(s.provider)!;
    const d = deferred<string>();
    s.transcribe.mockReturnValue(d.promise);
    await s.provider.pick();
    const stopping = s.provider.pick();
    await flush();
    link.showMicError("no-mic");
    expect(s.provider.view().active).toBe(true);
    expect(s.text()).toContain("No microphone found.");
    d.resolve("ok");
    await stopping;
  });

  it("showLoadError uses the override Retry once and then falls back to dictation retry", async () => {
    const s = setup();
    const link = dictationLinks.get(s.provider)!;
    const override = vi.fn();
    link.showLoadError(override);
    const retry = s.slot.querySelector(".wa-dictation-retry");
    expect(retry).not.toBeNull();
    retry!.dispatchEvent(new CustomEvent("press"));
    expect(override).toHaveBeenCalledTimes(1);
    expect(s.slot.getAttribute("data-state")).toBe("idle");

    s.transcribe.mockRejectedValueOnce(new Error("fail"));
    await s.provider.pick();
    await s.provider.pick();
    s.transcribe.mockResolvedValueOnce("recovered");
    const retry2 = s.slot.querySelector(".wa-dictation-retry");
    retry2!.dispatchEvent(new CustomEvent("press"));
    await flush();
    expect(override).toHaveBeenCalledTimes(1);
    expect(s.insertText).toHaveBeenCalledWith("recovered");
  });

  it("clearError returns the slot to idle", () => {
    const s = setup();
    const link = dictationLinks.get(s.provider)!;
    link.showMicError("mic-blocked");
    expect(s.slot.getAttribute("data-state")).toBe("error");
    link.clearError();
    expect(s.slot.getAttribute("data-state")).toBe("idle");
  });

  it("engine() returns the one engine that dictation uses", async () => {
    const s = setup();
    const link = dictationLinks.get(s.provider)!;
    const shared = link.engine();
    await s.provider.pick();
    await s.provider.pick();
    await flush();
    expect(link.engine()).toBe(shared);
    expect(s.createEngine).toHaveBeenCalledTimes(1);
  });

  it("a rejected manifest gives the load error with Retry; Retry with a working manifest writes the kept recording", async () => {
    let fail = true;
    const readManifest = vi.fn(() => fail ? Promise.reject(new Error("stalled")) : Promise.resolve(null));
    const onError = vi.fn();
    const s = setup({ onError }, { readManifest });
    s.transcribe.mockResolvedValue("after retry");
    await s.provider.pick();
    await s.provider.pick();
    await flush();
    expect(s.slot.getAttribute("data-state")).toBe("error");
    expect(s.text()).toContain("Speech model failed to load.");
    expect(onError).toHaveBeenCalledWith(expect.objectContaining({ code: "model-load" }));
    fail = false;
    const retry = s.slot.querySelector(".wa-dictation-retry");
    expect(retry).not.toBeNull();
    retry!.dispatchEvent(new CustomEvent("press"));
    await flush();
    expect(s.insertText).toHaveBeenCalledWith("after retry");
  });

  it("a recording started before the first onSessionChange goes on; a real change drops it; same id twice changes nothing", async () => {
    const s = setup();
    s.transcribe.mockResolvedValue("kept across first session");
    await s.provider.pick(); // recording starts before any session id
    s.provider.onSessionChange?.("s1"); // first session id: not a chat change
    expect(s.discard).not.toHaveBeenCalled();
    expect(s.provider.view().icon).toBe("stop");
    s.provider.onSessionChange?.("s1"); // same id again: nothing changes
    expect(s.discard).not.toHaveBeenCalled();
    await s.provider.pick(); // stop and transcribe
    await flush();
    expect(s.insertText).toHaveBeenCalledWith("kept across first session");

    // A real change to a different session id still drops the recording
    await s.provider.pick();
    s.provider.onSessionChange?.("s2");
    expect(s.discard).toHaveBeenCalledTimes(1);
    expect(s.provider.view().icon).toBe("mic");
  });
});
