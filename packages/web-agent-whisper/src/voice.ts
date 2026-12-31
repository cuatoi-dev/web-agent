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
import type {
  ActiveSpeaker,
  AgentVoice,
  AgentVoiceDeps,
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

  const states = new Map<string, boolean>();
  const picks = new Map<string, number>(); // presses of the speaker button, per chat
  const listeners = new Set<() => void>();
  const voiceWaiters: Array<() => void> = [];
  let current = "";
  let usableVoice: SpeechVoiceLike | null = null;
  let voicesEverLoaded = false;
  let warnedUnknownVoice = false;
  let activeSpeaker: ActiveSpeaker | null = null;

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
    return states.get(sessionId) ?? defaultOn;
  }

  function setOn(sessionId: string, on: boolean): void {
    states.set(sessionId, on);
    if (!on && activeSpeaker?.sessionId === sessionId) activeSpeaker.stop("off");
    notify();
  }

  function pick(): void {
    if (!usableVoice) return;
    picks.set(current, (picks.get(current) ?? 0) + 1);
    setOn(current, !isOn(current));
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

  function splitSentences(text: string): string[] {
    if (typeof Intl.Segmenter !== "function") return [text];
    const segmenter = new Intl.Segmenter(undefined, { granularity: "sentence" });
    const parts: string[] = [];
    for (const seg of segmenter.segment(text)) {
      if (seg.segment.trim().length > 0) parts.push(seg.segment);
    }
    return parts.length > 0 ? parts : [text];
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
      const sessionId = ctx.sessionId ?? current;
      await waitForVoices(ctx.signal);
      const voice = usableVoice;
      const synth = synthesis;
      if (!voice || !synth) return { content: UNAVAILABLE_TEXT, isError: true };
      if (!isOn(sessionId)) return { content: VOICE_OFF_TEXT, isError: true };
      const release = await enterSpeechQueue();
      try {
        if (ctx.signal.aborted) return { content: STOPPED_TEXT, isError: true };
        if (!isOn(sessionId)) return { content: VOICE_OFF_TEXT, isError: true };
        for (const sentence of splitSentences(t)) {
          if (ctx.signal.aborted) return { content: STOPPED_TEXT, isError: true };
          if (!isOn(sessionId)) return { content: VOICE_OFF_TEXT, isError: true };
          const outcome = await speakOne(synth, voice, sentence, sessionId, ctx.signal);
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
      if (!usableVoice) {
        return {
          icon: "volume_off",
          label: labels.unavailable,
          disabled: true,
          tooltip: labels.unavailable,
        };
      }
      if (isOn(current)) return { icon: "volume_up", label: labels.on, tooltip: labels.on };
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
    onSessionChange(sessionId) {
      current = sessionId;
      notify();
    },
    // Closing the session stops a sentence that is speaking and settles its
    // `say` call as "Stopped.". Listeners and state stay: a host can reuse this provider.
    dispose() {
      activeSpeaker?.stop("dispose");
    },
  };

  const voice: AgentVoice = { toggle, sayTool, isOn, setOn };
  voiceLinks.set(voice, { isOn, setOn, picks: (sessionId) => picks.get(sessionId) ?? 0 });
  return voice;
}
