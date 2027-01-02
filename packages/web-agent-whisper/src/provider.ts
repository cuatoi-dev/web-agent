import type { AttachmentProvider, AttachmentProviderView, ComposerApi } from "@cuatoi/web-agent-core";
import { cleanTranscript, folderUrl, formatElapsed, isSilent } from "./audio-utils.js";
import { DEFAULT_WHISPER_LABELS } from "./labels.js";
import { createSlot, PROVIDER_ID } from "./slot-view.js";
import { dictationLinks } from "./links.js";
import { createSpeechSelector } from "./speech-choice.js";
import { createSpeechEngines } from "./speech-engines.js";
import { badgeOf, findLanguage, languageName } from "./speech-languages.js";
import type { SpeechEngines } from "./speech.types.js";
import type {
  DictationDeps, DictationPhase, Recording, WhisperDictationErrorCode, WhisperDictationLabels,
  WhisperDictationOptions,
} from "./types.js";

const TICK_MS = 250;

export function createDictationProvider(options: WhisperDictationOptions, deps: DictationDeps): AttachmentProvider {
  const labels: WhisperDictationLabels = { ...DEFAULT_WHISPER_LABELS, ...(options.labels ?? {}) };
  const base = folderUrl(options.baseUrl ?? "/web-agent-whisper/", deps.document.baseURI);
  const modelUrl = folderUrl(options.modelUrl ?? base + "models/", deps.document.baseURI);
  const wasmUrl = folderUrl(options.wasmUrl ?? base + "ort/", deps.document.baseURI);
  const maxMs = (options.maxSeconds ?? 120) * 1000;
  const speech = createSpeechSelector({
    modelUrl,
    wasmUrl,
    language: options.language,
    words: options.words ?? [],
    languages: options.languages,
    runtimes: options.runtimes ?? [],
    readManifest: deps.readManifest,
    documentLang: deps.documentLang,
  });

  // support check (state 7). Order: HTTPS, then mic API, then WebAssembly.
  const unsupported: string | null = !deps.isSecureContext() ? labels.needsHttps
    : !deps.hasGetUserMedia() ? labels.needsMicApi
    : !deps.hasWasm() ? labels.needsWasm
    : null;

  let phase: DictationPhase = "idle";
  let error: { code: WhisperDictationErrorCode; message: string; help: string; retry: boolean } | null = null;
  let starting = false; // getUserMedia in flight: ignore a second press
  let rec: Recording | null = null;
  let startedAt = 0;
  let timer: ReturnType<typeof setInterval> | null = null;
  let kept: Float32Array | null = null; // the recording kept for Retry
  let engine: SpeechEngines | null = null;
  let unProgress: (() => void) | null = null;
  let api: ComposerApi | null = null;
  const listeners = new Set<() => void>();
  let blocked = false; // Live is on: the dictation button is disabled
  let retryOverride: (() => void) | null = null; // Live's load error: Retry starts Live again
  let startPromise: Promise<void> | null = null; // the last start(), for finishRecording()
  let activeSession: string | null = null; // null until the first session id arrives
  let chat = 0; // counts chat changes: a recording belongs to the chat in which it was spoken
  let turn = 0; // counts cancels: a transcription belongs to the recording it was started for

  const slot = createSlot(deps.document, labels, () => onRetryPressed());

  function notify(): void { render(); for (const l of listeners) l(); }

  function loadingText(): string | null {
    if (!engine || !engine.isLoading()) return null;
    return engine.isStarting() ? labels.startingModel : labels.loadingModel.replace("{pct}", String(engine.percent()));
  }

  function render(): void {
    slot.render({
      state: error ? "error" : phase,
      elapsed: formatElapsed((deps.now() - startedAt) / 1000),
      statusText: phase === "transcribing" ? (loadingText() ?? labels.transcribing) : labels.listening,
      loadingText: phase === "listening" ? loadingText() : null,
      error: error ? { message: error.message, help: error.help, retry: error.retry } : null,
    });
  }

  function showError(code: WhisperDictationErrorCode, retryable = false, fromLive = false): void {
    const [message, help] = code === "mic-blocked" ? [labels.micBlocked, labels.micBlockedHelp]
      : code === "no-mic" ? [labels.noMic, labels.noMicHelp]
      : code === "model-load" ? [labels.modelLoad, labels.modelLoadHelp]
      : [labels.noSpeech, labels.noSpeechHelp];
    error = { code, message, help, retry: retryable }; // one at a time: replaces any previous
    if (!fromLive) {
      phase = "idle";
      retryOverride = null; // dictation's own error: Retry is dictation's again
    }
    options.onError?.({ code, message });
    notify();
  }

  function getEngine(): SpeechEngines {
    if (!engine) {
      engine = createSpeechEngines(() => speech.choose(), deps.createEngine);
      unProgress = engine.onProgress(() => notify());
    }
    return engine;
  }

  /** The badge of the listening language; none with fewer than 2 languages. */
  function badge(): { badge: string; badgeLabel: string } | Record<string, never> {
    const code = speech.languages().length > 0 ? speech.current() : undefined;
    return code === undefined ? {} : { badge: badgeOf(code), badgeLabel: languageName(code) };
  }

  function stopTimer(): void { if (timer) clearInterval(timer); timer = null; }

  /** Stop while transcribing or loading: the recording is dropped, the microphone is ready at once, the load goes on. */
  function cancelTranscribe(): void {
    turn += 1;
    kept = null;
    engine?.cancelTranscription(); // a running transcription ends its worker; a load goes on
    deps.document.removeEventListener("keydown", onKeyDown, true);
    phase = "idle";
    notify();
  }

  function onKeyDown(e: KeyboardEvent): void { // registered in the capture phase on document
    if (e.key !== "Escape" || (phase !== "listening" && phase !== "transcribing")) return;
    e.preventDefault();
    if (phase === "transcribing") {
      cancelTranscribe();
      return;
    }
    rec?.discard();
    rec = null;
    stopTimer();
    deps.document.removeEventListener("keydown", onKeyDown, true);
    phase = "idle";
    notify();
  }

  async function start(): Promise<void> {
    error = null;
    retryOverride = null;
    starting = true;
    const mine = chat;
    notify();
    let stream: MediaStream;
    try {
      stream = await deps.getUserMedia();
    } catch (e) {
      starting = false;
      const name = (e as { name?: string } | null)?.name;
      if (name === "NotFoundError" || name === "OverconstrainedError") showError("no-mic");
      else showError("mic-blocked"); // NotAllowedError, SecurityError and any other denial
      return;
    }
    starting = false;
    rec = deps.startRecording(stream);
    if (chat !== mine) { // the chat changed while the microphone opened: this recording is not for the new chat
      rec.discard();
      rec = null;
      notify();
      return;
    }
    phase = "listening";
    startedAt = deps.now();
    timer = setInterval(() => {
      if (deps.now() - startedAt >= maxMs) void stopAndTranscribe(); // criterion 7
      else notify();
    }, TICK_MS);
    deps.document.addEventListener("keydown", onKeyDown, true);
    getEngine().reselect(); // the language of this chat, chosen now
    getEngine().ensureLoaded().catch(() => undefined); // talk at once; failure surfaces at transcribe
    notify();
  }

  async function stopAndTranscribe(): Promise<void> {
    if (phase !== "listening" || !rec) return;
    stopTimer();
    const r = rec;
    const mine = chat;
    const myTurn = turn;
    rec = null;
    phase = "transcribing"; // Escape stays registered: it cancels from here on
    notify();
    const audio = await r.stop();
    if (turn !== myTurn) return; // cancelled while the recording ended
    if (chat !== mine) { endTranscribing(); return; } // the chat changed: drop the recording
    if (isSilent(audio)) { deps.document.removeEventListener("keydown", onKeyDown, true); showError("no-speech"); return; } // silent recording: nothing to transcribe
    kept = audio;
    await transcribe(audio);
  }

  function endTranscribing(): void {
    deps.document.removeEventListener("keydown", onKeyDown, true);
    phase = "idle";
    notify();
  }

  async function transcribe(audio: Float32Array): Promise<void> {
    phase = "transcribing";
    error = null;
    const mine = chat;
    const myTurn = turn;
    deps.document.addEventListener("keydown", onKeyDown, true); // Escape cancels (the same listener is added once)
    notify();
    let raw: string;
    try {
      raw = await getEngine().transcribe(audio);
    } catch {
      if (turn !== myTurn) return; // cancelled: no error, the microphone is already ready
      deps.document.removeEventListener("keydown", onKeyDown, true);
      if (chat !== mine) { phase = "idle"; notify(); return; }
      showError("model-load", true); // load or infer failure; recording kept (state 6)
      return;
    }
    if (turn !== myTurn) return; // cancelled: the text of the dropped recording is not written
    deps.document.removeEventListener("keydown", onKeyDown, true);
    if (chat !== mine) { phase = "idle"; notify(); return; } // the text belongs to the old chat: do not write it here
    const text = cleanTranscript(raw);
    if (text === "") { kept = null; showError("no-speech"); return; }
    kept = null;
    phase = "idle";
    if (api) api.insertText(text); // raw trimmed transcript; the seam adds the space
    else console.warn("[web-agent-whisper] no composer attached; transcript dropped");
    notify();
  }

  async function retry(): Promise<void> {
    if (!kept || phase !== "idle") return;
    await transcribe(kept);
  }

  function onRetryPressed(): void {
    if (retryOverride) {
      const again = retryOverride;
      retryOverride = null;
      error = null;
      notify();
      again();
      return;
    }
    void retry();
  }

  const provider: AttachmentProvider = {
    id: PROVIDER_ID,
    label: labels.dictate,
    icon: "mic",
    view(): AttachmentProviderView {
      if (unsupported) return { icon: "mic", label: labels.dictate, disabled: true, tooltip: unsupported };
      const b = badge();
      if (phase === "listening") return { icon: "stop", label: labels.stop, tooltip: labels.stop, active: true, ...b };
      if (phase === "transcribing") return { icon: "stop", label: labels.stop, tooltip: labels.stop, active: true, ...b };
      if (starting) {
        return { icon: "mic", label: labels.transcribing, disabled: true, tooltip: labels.transcribing, active: true, ...b };
      }
      if (blocked) return { icon: "mic", label: labels.dictate, disabled: true, tooltip: labels.dictate, ...b };
      return { icon: "mic", label: labels.dictate, tooltip: labels.dictate, ...b };
    },
    attachComposer(composer) {
      api = composer;
      void speech.read().then(() => notify(), () => notify()); // models.json once, before the menu exists
    },
    attachPreferences(prefs) { speech.attach(prefs); },
    onSessionChange(sessionId) {
      if (activeSession === sessionId) return; // same id again: nothing changes
      const first = activeSession === null;
      activeSession = sessionId;
      if (first) {
        // What started before the first chat belongs to this chat.
        if (phase === "listening") {
          getEngine().reselect();
          getEngine().ensureLoaded().catch(() => undefined);
        } else if (phase === "idle" && !starting) {
          getEngine().reselect();
        }
        notify();
        return;
      }
      chat += 1;
      if (phase === "listening") { // a recording in progress belongs to the old chat
        stopTimer();
        rec?.discard();
        rec = null;
        deps.document.removeEventListener("keydown", onKeyDown, true);
        phase = "idle";
      }
      kept = null; // Retry is for the chat of the recording
      if (error && !retryOverride) error = null;
      getEngine().reselect(); // that chat's language at the next use
      notify();
    },
    contextChoices() {
      if (unsupported || blocked || starting || phase !== "idle") return [];
      const langs = speech.languages();
      const current = speech.current();
      const checked = current === undefined ? undefined : findLanguage(langs, current);
      return langs.map((code) => ({ id: code, label: languageName(code), badge: badgeOf(code), checked: code === checked }));
    },
    pickContext(id) {
      if (unsupported || blocked || starting || phase !== "idle") return;
      speech.set(id);
      getEngine().reselect(); // the model loads at the next use
      notify();
    },
    async pick() {
      if (unsupported || starting || blocked) return;
      if (phase === "transcribing") { cancelTranscribe(); return; }
      if (phase === "listening") { await stopAndTranscribe(); return; }
      kept = null;
      startPromise = start();
      await startPromise;
    },
    hasPending: () => false, // dictation never contributes to a sent message
    onUserPrompt: () => undefined,
    slot() { render(); return slot.root; },
    subscribe(listener) { listeners.add(listener); return () => { listeners.delete(listener); }; },
    dispose() {
      stopTimer();
      rec?.discard();
      rec = null;
      deps.document.removeEventListener("keydown", onKeyDown, true);
      unProgress?.();
      engine?.dispose();
      engine = null;
      listeners.clear();
      slot.root.remove();
    },
  };
  dictationLinks.set(provider, {
    unsupported: () => unsupported,
    modelUrl,
    wasmUrl,
    engine: getEngine,
    isRecording: () => starting || phase === "listening",
    async finishRecording() {
      if (startPromise) await startPromise; // the microphone is still opening
      if (phase === "listening") await stopAndTranscribe();
    },
    setBlocked(b) {
      blocked = b;
      notify();
    },
    showMicError(code) {
      showError(code, false, true);
    },
    showLoadError(onRetry) {
      retryOverride = onRetry;
      showError("model-load", true, true);
    },
    clearError() {
      if (!error && !retryOverride) return;
      error = null;
      retryOverride = null;
      notify();
    },
  });
  return provider;
}
