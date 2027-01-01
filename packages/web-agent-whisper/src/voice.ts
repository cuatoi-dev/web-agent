import { z } from "zod";
import type {
  AttachmentProvider,
  AttachmentProviderView,
  CustomToolDef,
  ToolContext,
  ToolOutcome,
} from "@cuatoi/web-agent-core";
import { DEFAULT_AGENT_VOICE_LABELS } from "./labels.js";
import { enterSpeechQueue } from "./voice-queue.js";
import { voiceLinks } from "./links.js";
import { createVoiceState } from "./voice-state.js";
import { folderUrl } from "./audio-utils.js";
import { splitPieces, splitSentences } from "./speech-split.js";
import type { KokoroEngine, KokoroJob, KokoroPieceError, KokoroWait, StopGate, StopReason } from "./kokoro.types.js";
import type {
  ActiveSpeaker,
  AgentVoice,
  AgentVoiceDeps,
  AgentVoiceKokoroOptions,
  AgentVoiceLabels,
  AgentVoiceOptions,
  SpeechOutcome,
  SpeechSynthesisLike,
  SpeechVoiceLike,
} from "./types.js";

// The result text is written for the model. The chat shows a different line for it (see `phrase`).
const VOICE_OFF_TEXT = "The user turned the agent voice off. Reply in text.";
const VOICE_OFF_PHRASE = "the agent voice is off.";
const UNAVAILABLE_TEXT = "Speech is not available on this computer.";
const STOPPED_TEXT = "Stopped.";
const TIMEOUT_TEXT = "Speech timed out.";
const BLOCKED_TEXT = "Speech failed: audio is blocked.";
const VOICE_LOAD_TEXT = "The natural voice could not load. The system voice speaks instead.";
const DEFAULT_BASE_URL = "/web-agent-whisper/";
const VOICE_LIST_TIMEOUT_MS = 5000;
const MS_PER_CHAR = 150;
const SAY_DESCRIPTION =
  "Use say for short spoken updates to the user. It does not replace your written reply.";

const SAY_INPUT_SCHEMA = z.object({ text: z.string() }).strict();

function normalizeLang(tag: string): string {
  return tag.trim().toLowerCase().replace(/_/g, "-");
}

export function createAgentVoice(options: AgentVoiceOptions, deps: AgentVoiceDeps): AgentVoice {
  const labels: AgentVoiceLabels = { ...DEFAULT_AGENT_VOICE_LABELS, ...(options.labels ?? {}) };
  const defaultOn = options.defaultOn ?? false;
  const rate = options.rate ?? 1;
  const pitch = options.pitch ?? 1;
  const maxChars = options.maxChars ?? 500;
  const sentenceTimeoutMs = options.sentenceTimeoutMs ?? 15000;
  const synthesis = deps.getSynthesis();

  const state = createVoiceState(defaultOn);
  const listeners = new Set<() => void>();
  const voiceWaiters: Array<() => void> = [];
  let usableVoice: SpeechVoiceLike | null = null;
  let voicesEverLoaded = false;
  let warnedUnknownVoice = false;
  let activeSpeaker: ActiveSpeaker | null = null;

  // Kokoro unless the host sets `kokoro: false`. With `false`, deps.kokoro is never called, and every
  // line below that reads `engine` is skipped: the system-voice code path, unchanged. `undefined` or
  // `true` uses the default folders; an object overrides them.
  const kokoroOpts =
    options.kokoro === false ? null : options.kokoro === true || options.kokoro === undefined ? {} : options.kokoro;
  // A const, so that every closure below sees it narrowed.
  const engine: KokoroEngine | null = kokoroOpts ? kokoroEngineFor(kokoroOpts) : null;
  function kokoroEngineFor(o: AgentVoiceKokoroOptions): KokoroEngine {
    const base = folderUrl(o.baseUrl ?? DEFAULT_BASE_URL, deps.baseURI());
    const modelUrl = folderUrl(o.modelUrl ?? `${base}models/`, deps.baseURI());
    const wasmUrl = folderUrl(o.wasmUrl ?? `${base}ort/`, deps.baseURI());
    return deps.kokoro(modelUrl, wasmUrl);
  }
  let joinedAttempt = 0; // the last attempt this voice started or joined
  let reportedAttempt = 0; // the last attempt this voice reported with onError("voice-load")
  let warnedKokoroVoice = false;

  function join(attempt: number): void {
    joinedAttempt = attempt;
  }

  function startKokoro(): void {
    if (engine) join(engine.ensureLoading()); // also from "failed": the off-and-on retry
  }

  engine?.subscribe(() => {
    if (engine && engine.state() === "failed" && joinedAttempt === engine.attempt() && reportedAttempt !== joinedAttempt) {
      reportedAttempt = joinedAttempt;
      options.onError?.({ code: "voice-load", message: VOICE_LOAD_TEXT });
    }
    notify();
  });

  function kokoroVoice(): string {
    const list = engine ? engine.voices() : [];
    const wanted = kokoroOpts?.voice;
    if (wanted && list.includes(wanted)) return wanted;
    if (wanted && !warnedKokoroVoice) {
      warnedKokoroVoice = true;
      console.warn(`[web-agent-whisper] Kokoro voice "${wanted}" is not in models.json; using "${list[0]}".`);
    }
    return list[0];
  }

  function refreshVoice(): void {
    const raw = synthesis ? synthesis.getVoices() : [];
    if (raw.length > 0) voicesEverLoaded = true;
    const local = raw.filter((v) => v.localService === true);
    const wantedName = options.voice ?? "";
    if (wantedName !== "") {
      const exact = local.find((v) => v.name === wantedName);
      if (exact) {
        usableVoice = exact;
        return;
      }
      if (voicesEverLoaded && !warnedUnknownVoice) {
        warnedUnknownVoice = true;
        console.warn(
          `[web-agent-whisper] voice "${wantedName}" is not available; using the language instead.`,
        );
      }
    }
    const wantedRaw = options.lang?.trim() || deps.documentLang().trim() || "en-US";
    const wanted = normalizeLang(wantedRaw);
    const base = wanted.split("-")[0];
    usableVoice =
      local.find((v) => normalizeLang(v.lang) === wanted)
      ?? local.find((v) => normalizeLang(v.lang).split("-")[0] === base)
      ?? null;
  }

  function notify(): void {
    for (const listener of [...listeners]) listener();
  }

  function onVoicesChanged(): void {
    refreshVoice();
    const waiting = voiceWaiters.splice(0, voiceWaiters.length);
    for (const finish of waiting) finish();
    notify();
  }

  refreshVoice();
  synthesis?.addEventListener("voiceschanged", onVoicesChanged);

  function isOn(sessionId: string): boolean {
    return state.isOn(sessionId);
  }

  function stopIfOff(sessionId: string): void {
    if (!isOn(sessionId) && activeSpeaker?.sessionId === sessionId) activeSpeaker.stop("off");
  }

  function setOn(sessionId: string, on: boolean): void {
    const was = isOn(sessionId);
    state.choose(sessionId, on);
    stopIfOff(sessionId);
    // Nothing loads for a chat that is not open.
    if (on && !was && sessionId === state.active()) startKokoro();
    notify();
  }

  /** Live turns the voice on for its own time. The stored choice does not change. */
  function hold(sessionId: string): void {
    const was = isOn(sessionId);
    state.hold(sessionId);
    // The voice can be on with nothing loaded yet, because opening a chat loads nothing.
    if (!was || engine?.state() === "idle") startKokoro();
    notify();
  }

  function release(sessionId: string): void {
    state.release(sessionId);
    stopIfOff(sessionId);
    notify();
  }

  function pick(): void {
    if (!usableVoice && !engine) return;
    setOn(state.active(), !isOn(state.active()));
  }

  function waitForVoices(signal: AbortSignal): Promise<void> {
    if (!synthesis || voicesEverLoaded) return Promise.resolve();
    return new Promise<void>((resolve) => {
      let done = false;
      let timer: ReturnType<typeof setTimeout> | null = null;

      function finish(): void {
        if (done) return;
        done = true;
        const i = voiceWaiters.indexOf(finish);
        if (i >= 0) voiceWaiters.splice(i, 1);
        if (timer !== null) deps.clearTimeout(timer);
        signal.removeEventListener("abort", finish);
        resolve();
      }

      voiceWaiters.push(finish);
      timer = deps.setTimeout(finish, VOICE_LIST_TIMEOUT_MS);
      if (signal.aborted) finish();
      else signal.addEventListener("abort", finish, { once: true });
    });
  }

  function speakOne(
    synth: SpeechSynthesisLike,
    voice: SpeechVoiceLike,
    sentence: string,
    sessionId: string,
    signal: AbortSignal,
  ): Promise<SpeechOutcome> {
    return new Promise<SpeechOutcome>((resolve) => {
      // The local `utt` keeps the utterance referenced for the whole wait
      // (Chrome can drop the events of an unreferenced utterance).
      const utt = deps.createUtterance(sentence);
      utt.voice = voice;
      utt.lang = voice.lang;
      utt.rate = rate;
      utt.pitch = pitch;
      let settled = false;
      let timer: ReturnType<typeof setTimeout> | null = null;
      const me: ActiveSpeaker = {
        sessionId,
        stop: (reason) => finish(reason === "off" ? { kind: "off" } : { kind: "abort" }),
      };

      function finish(outcome: SpeechOutcome): void {
        if (settled) return;
        settled = true;
        utt.onend = null;
        utt.onerror = null;
        if (timer !== null) deps.clearTimeout(timer);
        signal.removeEventListener("abort", onAbort);
        if (activeSpeaker === me) activeSpeaker = null;
        if (outcome.kind !== "end") synth.cancel();
        resolve(outcome);
      }
      function onAbort(): void {
        finish({ kind: "abort" });
      }

      utt.onend = () => finish({ kind: "end" });
      utt.onerror = (ev) => finish({ kind: "error", error: ev.error });
      activeSpeaker = me;
      signal.addEventListener("abort", onAbort, { once: true });
      const limit = sentenceTimeoutMs + (MS_PER_CHAR * sentence.length) / rate;
      timer = deps.setTimeout(() => finish({ kind: "timeout" }), limit);
      synth.speak(utt);
      if (signal.aborted) finish({ kind: "abort" });
    });
  }

  /** The stop gate of one say call with Kokoro. It is the active speaker for its whole time. */
  function openGate(sessionId: string, signal: AbortSignal): StopGate {
    let done = false;
    let resolveStop: (reason: StopReason) => void = () => undefined;
    const stopped = new Promise<StopReason>((resolve) => {
      resolveStop = resolve;
    });
    const me: ActiveSpeaker = { sessionId, stop: (reason) => finish(reason) };
    function cleanup(): void {
      signal.removeEventListener("abort", onAbort);
      if (activeSpeaker === me) activeSpeaker = null;
    }
    function finish(reason: StopReason): void {
      if (done) return;
      done = true;
      cleanup();
      resolveStop(reason);
    }
    function onAbort(): void {
      finish("abort");
    }
    activeSpeaker = me;
    signal.addEventListener("abort", onAbort, { once: true });
    if (signal.aborted) finish("abort");
    return {
      stopped,
      close() {
        if (done) return;
        done = true;
        cleanup();
      },
    };
  }

  function stopResult(reason: StopReason): ToolOutcome {
    return { content: reason === "off" ? VOICE_OFF_TEXT : STOPPED_TEXT, isError: true };
  }

  function pieceFailed(error: KokoroPieceError): ToolOutcome {
    if (error.kind === "timeout") {
      options.onError?.({ code: "timeout", message: TIMEOUT_TEXT });
      return { content: TIMEOUT_TEXT, isError: true };
    }
    const message = `Speech failed: ${error.message}.`;
    options.onError?.({ code: "speech-failed", message });
    return { content: message, isError: true };
  }

  /** The system voice, sentence by sentence. */
  async function speakSystem(
    synth: SpeechSynthesisLike,
    voice: SpeechVoiceLike,
    t: string,
    sessionId: string,
    signal: AbortSignal,
  ): Promise<ToolOutcome> {
    for (const sentence of splitSentences(t)) {
      if (signal.aborted) return { content: STOPPED_TEXT, isError: true };
      if (!isOn(sessionId)) return { content: VOICE_OFF_TEXT, isError: true };
      const outcome = await speakOne(synth, voice, sentence, sessionId, signal);
      if (outcome.kind === "end") continue;
      if (outcome.kind === "timeout") {
        options.onError?.({ code: "timeout", message: TIMEOUT_TEXT });
        return { content: TIMEOUT_TEXT, isError: true };
      }
      if (outcome.kind === "error") {
        const message = `Speech failed: ${outcome.error}.`;
        options.onError?.({ code: "speech-failed", message });
        return { content: message, isError: true };
      }
      if (outcome.kind === "off") return { content: VOICE_OFF_TEXT, isError: true };
      return { content: STOPPED_TEXT, isError: true };
    }
    return { content: '{"spoken":true}' };
  }

  /** Kokoro is ready: make the pieces one at a time, ask for the next while this one plays. */
  async function speakKokoro(k: KokoroEngine, t: string, gate: StopGate): Promise<ToolOutcome> {
    const pieces = splitPieces(t);
    const voiceName = kokoroVoice();
    const request = (text: string): KokoroJob => {
      const job = k.make(text, voiceName, rate);
      job.result.catch(() => undefined); // read below; this only stops an "unhandled rejection"
      return job;
    };
    let next: KokoroJob | null = request(pieces[0]);
    for (let i = 0; next; i++) {
      const job: KokoroJob = next;
      const got: KokoroWait = await Promise.race([
        job.result.then(
          (piece): KokoroWait => ({ kind: "piece", piece }),
          (error: KokoroPieceError): KokoroWait => ({ kind: "error", error }),
        ),
        gate.stopped.then((reason): KokoroWait => ({ kind: "stop", reason })),
      ]);
      if (got.kind === "stop") {
        job.cancel();
        return stopResult(got.reason);
      }
      if (got.kind === "error") return pieceFailed(got.error);
      next = i + 1 < pieces.length ? request(pieces[i + 1]) : null;
      const played = await deps.player().play(got.piece.samples, got.piece.sampleRate, gate.stopped);
      if (played.kind === "end") continue;
      next?.cancel();
      if (played.kind === "stop") return stopResult(played.reason);
      options.onError?.({ code: "speech-failed", message: BLOCKED_TEXT });
      return { content: BLOCKED_TEXT, isError: true };
    }
    return { content: '{"spoken":true}' };
  }

  /** say with `kokoro` set. Runs inside the page-wide queue. */
  async function sayKokoro(k: KokoroEngine, t: string, sessionId: string, signal: AbortSignal): Promise<ToolOutcome> {
    const gate = openGate(sessionId, signal);
    try {
      if (k.state() !== "failed") join(k.ensureLoading());
      const first = await Promise.race([
        k.whenSettled(),
        gate.stopped.then((reason) => ({ reason })),
      ]);
      if (typeof first === "object") return stopResult(first.reason);
      if (first === "ready") return await speakKokoro(k, t, gate);
      // failed: the system voice speaks instead
      const waited = await Promise.race([waitForVoices(signal).then(() => null), gate.stopped]);
      if (waited) return stopResult(waited);
      gate.close(); // speakOne sets its own active speaker
      const voice = usableVoice;
      const synth = synthesis;
      if (!voice || !synth) return { content: UNAVAILABLE_TEXT, isError: true };
      return await speakSystem(synth, voice, t, sessionId, signal);
    } finally {
      gate.close();
    }
  }

  const sayTool: CustomToolDef = {
    name: "say",
    description: SAY_DESCRIPTION,
    inputSchema: SAY_INPUT_SCHEMA,
    promptSnippet: SAY_DESCRIPTION,
    icon: "volume_up",
    phrase: (step, agent) => {
      const text = typeof step.input.text === "string" ? step.input.text : "";
      if (step.failed) {
        // "Reply in text." is an instruction for the model; the user sees only the cause.
        if (step.outcomeSummary === VOICE_OFF_TEXT) return `${agent} could not speak: ${VOICE_OFF_PHRASE}`;
        return `${agent} could not speak: ${step.outcomeSummary}`;
      }
      return text ? `${agent} said: "${text}"` : `${agent} said something`;
    },
    inProgressPhrase: (agent, step) => {
      const raw = step ? step.input.text : undefined;
      const text = typeof raw === "string" ? raw : "";
      return text ? `${agent} is saying "${text}"` : `${agent} is speaking…`;
    },
    phraseWraps: () => true,
    async execute(input: Record<string, unknown>, ctx: ToolContext): Promise<ToolOutcome> {
      const t = (typeof input.text === "string" ? input.text : "").trim();
      if (t.length === 0 || t.length > maxChars) {
        return { content: `Text must be 1-${maxChars} characters.`, isError: true };
      }
      const sessionId = ctx.sessionId ?? state.active();
      if (engine) {
        if (!isOn(sessionId)) return { content: VOICE_OFF_TEXT, isError: true };
        const release = await enterSpeechQueue();
        try {
          if (ctx.signal.aborted) return { content: STOPPED_TEXT, isError: true };
          if (!isOn(sessionId)) return { content: VOICE_OFF_TEXT, isError: true };
          return await sayKokoro(engine, t, sessionId, ctx.signal);
        } finally {
          release();
        }
      }
      // kokoro unset or false: today's code, unchanged
      await waitForVoices(ctx.signal);
      const voice = usableVoice;
      const synth = synthesis;
      if (!voice || !synth) return { content: UNAVAILABLE_TEXT, isError: true };
      if (!isOn(sessionId)) return { content: VOICE_OFF_TEXT, isError: true };
      const release = await enterSpeechQueue();
      try {
        if (ctx.signal.aborted) return { content: STOPPED_TEXT, isError: true };
        if (!isOn(sessionId)) return { content: VOICE_OFF_TEXT, isError: true };
        return await speakSystem(synth, voice, t, sessionId, ctx.signal);
      } finally {
        release();
      }
    },
  };

  const toggle: AttachmentProvider = {
    id: "agent-voice",
    label: labels.off,
    icon: "volume_off",
    view(): AttachmentProviderView {
      if (engine) {
        // With Kokoro the button is always enabled.
        if (!isOn(state.active())) return { icon: "volume_off", label: labels.off, tooltip: labels.off };
        if (engine.state() === "loading") {
          const pct = engine.percent();
          const text = labels.loading.replace("{pct}", String(pct));
          return { icon: "volume_up", label: text, tooltip: text, progress: pct };
        }
        return { icon: "volume_up", label: labels.on, tooltip: labels.on };
      }
      if (!usableVoice) {
        return {
          icon: "volume_off",
          label: labels.unavailable,
          disabled: true,
          tooltip: labels.unavailable,
        };
      }
      if (isOn(state.active())) return { icon: "volume_up", label: labels.on, tooltip: labels.on };
      return { icon: "volume_off", label: labels.off, tooltip: labels.off };
    },
    pick,
    hasPending: () => false,
    onUserPrompt: () => undefined,
    subscribe(listener) {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
    attachPreferences: (prefs) => state.attach(prefs),
    // Opening a chat loads nothing, also when its voice is on. `say`, a press
    // that turns the voice on, and Live start the load.
    onSessionChange(sessionId) {
      state.open(sessionId);
      notify();
    },
    // Closing the session stops a sentence that is speaking and settles its
    // `say` call as "Stopped.". Listeners and state stay: a host can reuse this provider.
    dispose() {
      activeSpeaker?.stop("dispose");
    },
  };

  const voice: AgentVoice = { toggle, sayTool, isOn, setOn };
  voiceLinks.set(voice, { hold, release });
  return voice;
}
