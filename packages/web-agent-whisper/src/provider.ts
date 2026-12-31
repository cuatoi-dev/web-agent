import type { AttachmentProvider, AttachmentProviderView, ComposerApi } from "@cuatoi/web-agent-core";
import { cleanTranscript, folderUrl, formatElapsed, isSilent } from "./audio-utils.js";
import { DEFAULT_WHISPER_LABELS } from "./labels.js";
import { createSlot, PROVIDER_ID } from "./slot-view.js";
import type {
  DictationDeps, DictationPhase, Recording, WhisperDictationErrorCode, WhisperDictationLabels,
  WhisperDictationOptions, WhisperEngine,
} from "./types.js";

const TICK_MS = 250;

export function createDictationProvider(options: WhisperDictationOptions, deps: DictationDeps): AttachmentProvider {
  const labels: WhisperDictationLabels = { ...DEFAULT_WHISPER_LABELS, ...(options.labels ?? {}) };
  const base = folderUrl(options.baseUrl ?? "/web-agent-whisper/", deps.document.baseURI);
  const modelUrl = folderUrl(options.modelUrl ?? base + "models/", deps.document.baseURI);
  const wasmUrl = folderUrl(options.wasmUrl ?? base + "ort/", deps.document.baseURI);
  const maxMs = (options.maxSeconds ?? 120) * 1000;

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
  let engine: WhisperEngine | null = null;
  let unProgress: (() => void) | null = null;
  let api: ComposerApi | null = null;
  const listeners = new Set<() => void>();

  const slot = createSlot(deps.document, labels, () => void retry());

  function notify(): void { render(); for (const l of listeners) l(); }

  function loadingText(): string | null {
    return engine && engine.isLoading() ? labels.loadingModel.replace("{pct}", String(engine.percent())) : null;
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

  function showError(code: WhisperDictationErrorCode, retryable = false): void {
    const [message, help] = code === "mic-blocked" ? [labels.micBlocked, labels.micBlockedHelp]
      : code === "no-mic" ? [labels.noMic, labels.noMicHelp]
      : code === "model-load" ? [labels.modelLoad, labels.modelLoadHelp]
      : [labels.noSpeech, labels.noSpeechHelp];
    error = { code, message, help, retry: retryable }; // one at a time: replaces any previous
    phase = "idle";
    options.onError?.({ code, message });
    notify();
  }

  function getEngine(): WhisperEngine {
    if (!engine) {
      engine = options.language !== undefined
        ? deps.createEngine(modelUrl, wasmUrl, options.language)
        : deps.createEngine(modelUrl, wasmUrl);
      unProgress = engine.onProgress(() => notify());
    }
    return engine;
  }

  function stopTimer(): void { if (timer) clearInterval(timer); timer = null; }

  function onKeyDown(e: KeyboardEvent): void { // finding 9: capture phase on document
    if (e.key !== "Escape" || phase !== "listening") return;
    e.preventDefault();
    rec?.discard();
    rec = null;
    stopTimer();
    deps.document.removeEventListener("keydown", onKeyDown, true);
    phase = "idle";
    notify();
  }

  async function start(): Promise<void> {
    error = null;
    starting = true;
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
    phase = "listening";
    startedAt = deps.now();
    timer = setInterval(() => {
      if (deps.now() - startedAt >= maxMs) void stopAndTranscribe(); // criterion 7
      else notify();
    }, TICK_MS);
    deps.document.addEventListener("keydown", onKeyDown, true);
    getEngine().ensureLoaded().catch(() => undefined); // talk at once; failure surfaces at transcribe
    notify();
  }

  async function stopAndTranscribe(): Promise<void> {
    if (phase !== "listening" || !rec) return;
    stopTimer();
    deps.document.removeEventListener("keydown", onKeyDown, true);
    const r = rec;
    rec = null;
    phase = "transcribing";
    notify();
    const audio = await r.stop();
    if (isSilent(audio)) { showError("no-speech"); return; } // finding 6
    kept = audio;
    await transcribe(audio);
  }

  async function transcribe(audio: Float32Array): Promise<void> {
    phase = "transcribing";
    error = null;
    notify();
    let raw: string;
    try {
      raw = await getEngine().transcribe(audio);
    } catch {
      showError("model-load", true); // load or infer failure; recording kept (state 6)
      return;
    }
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

  return {
    id: PROVIDER_ID,
    label: labels.dictate,
    icon: "mic",
    view(): AttachmentProviderView {
      if (unsupported) return { icon: "mic", label: labels.dictate, disabled: true, tooltip: unsupported };
      if (phase === "listening") return { icon: "stop", label: labels.stop, tooltip: labels.stop, active: true };
      if (phase === "transcribing" || starting)
        return { icon: "mic", label: labels.transcribing, disabled: true, tooltip: labels.transcribing, active: true };
      return { icon: "mic", label: labels.dictate, tooltip: labels.dictate };
    },
    attachComposer(composer) { api = composer; },
    async pick() {
      if (unsupported || starting || phase === "transcribing") return;
      if (phase === "listening") { await stopAndTranscribe(); return; }
      kept = null;
      await start();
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
}
