import type { ToolOutcome } from "@cuatoi/web-agent-core";
import { splitSentences } from "./speech-split.js";
import type { SpeechOutcome, SpeechSynthesisLike, SpeechVoiceLike } from "./types.js";
import type { SpeechGate, SystemVoice, SystemVoiceDeps } from "./voice.types.js";
import { STOPPED_TEXT, TIMEOUT_TEXT, UNAVAILABLE_TEXT, VOICE_OFF_TEXT } from "./voice-texts.js";

const VOICE_LIST_TIMEOUT_MS = 5000;
const MS_PER_CHAR = 150;

function normalizeLang(tag: string): string {
  return tag.trim().toLowerCase().replace(/_/g, "-");
}

/** The browser's own speech engine: the local voices, their language, and one sentence at a time. */
export function createSystemVoice(deps: SystemVoiceDeps): SystemVoice {
  const synthesis = deps.getSynthesis();
  const waiters: Array<() => void> = [];
  let voicesEverLoaded = false;
  let warnedUnknownVoice = false;

  function localVoices(): SpeechVoiceLike[] {
    const raw = synthesis ? synthesis.getVoices() : [];
    if (raw.length > 0) voicesEverLoaded = true;
    return raw.filter((v) => v.localService === true);
  }

  synthesis?.addEventListener("voiceschanged", () => {
    voicesEverLoaded = true;
    for (const finish of waiters.splice(0, waiters.length)) finish();
    pick(deps.language()); // warns once about an unknown `voice` name; wakes the button
    deps.onChange();
  });
  if (synthesis && synthesis.getVoices().length > 0) voicesEverLoaded = true;
  pick(deps.language());

  function named(): SpeechVoiceLike | null {
    const name = deps.voice ?? "";
    if (name === "") return null;
    const exact = localVoices().find((v) => v.name === name);
    if (!exact && voicesEverLoaded && !warnedUnknownVoice) {
      warnedUnknownVoice = true;
      console.warn(`[web-agent-whisper] voice "${name}" is not available; using the language instead.`);
    }
    return exact ?? null;
  }

  function pick(language: string): SpeechVoiceLike | null {
    const wantedName = named();
    if (wantedName) return wantedName;
    const local = localVoices();
    const wanted = normalizeLang(language.trim() || "en-US");
    const base = wanted.split("-")[0];
    return local.find((v) => normalizeLang(v.lang) === wanted)
      ?? local.find((v) => normalizeLang(v.lang).split("-")[0] === base)
      ?? null;
  }

  function wait(signal: AbortSignal): Promise<void> {
    if (!synthesis || voicesEverLoaded) return Promise.resolve();
    return new Promise<void>((resolve) => {
      let done = false;
      let timer: ReturnType<typeof setTimeout> | null = null;
      function finish(): void {
        if (done) return;
        done = true;
        const i = waiters.indexOf(finish);
        if (i >= 0) waiters.splice(i, 1);
        if (timer !== null) deps.clearTimeout(timer);
        signal.removeEventListener("abort", finish);
        resolve();
      }
      waiters.push(finish);
      timer = deps.setTimeout(finish, VOICE_LIST_TIMEOUT_MS);
      if (signal.aborted) finish();
      else signal.addEventListener("abort", finish, { once: true });
    });
  }

  function speakOne(synth: SpeechSynthesisLike, voice: SpeechVoiceLike, sentence: string, gate: SpeechGate): Promise<SpeechOutcome> {
    return new Promise<SpeechOutcome>((resolve) => {
      // The local `utt` keeps the utterance referenced for the whole wait
      // (Chrome can drop the events of an unreferenced utterance).
      const utt = deps.createUtterance(sentence);
      utt.voice = voice;
      utt.lang = voice.lang;
      utt.rate = deps.rate;
      utt.pitch = deps.pitch;
      utt.volume = deps.volume();
      let settled = false;
      let timer: ReturnType<typeof setTimeout> | null = null;

      function finish(outcome: SpeechOutcome): void {
        if (settled) return;
        settled = true;
        utt.onend = null;
        utt.onerror = null;
        if (timer !== null) deps.clearTimeout(timer);
        if (outcome.kind !== "end") synth.cancel();
        resolve(outcome);
      }

      utt.onend = () => finish({ kind: "end" });
      utt.onerror = (ev) => finish({ kind: "error", error: ev.error });
      const limit = deps.sentenceTimeoutMs + (MS_PER_CHAR * sentence.length) / deps.rate;
      const off = gate.onStop((reason) => finish(reason === "off" ? { kind: "off" } : { kind: "abort" }));
      timer = deps.setTimeout(() => {
        off();
        finish({ kind: "timeout" });
      }, limit);
      if (gate.signal.aborted) {
        off();
        finish(gate.reason() === "off" ? { kind: "off" } : { kind: "abort" });
        return;
      }
      synth.speak(utt);
    });
  }

  async function speak(voice: SpeechVoiceLike, text: string, gate: SpeechGate, language: string): Promise<ToolOutcome> {
    const synth = synthesis;
    if (!synth) return { content: UNAVAILABLE_TEXT, isError: true };
    for (const sentence of splitSentences(text, language)) {
      if (gate.signal.aborted) {
        return { content: gate.reason() === "off" ? VOICE_OFF_TEXT : STOPPED_TEXT, isError: true };
      }
      if (!deps.isOn(gate.sessionId)) return { content: VOICE_OFF_TEXT, isError: true };
      const outcome = await speakOne(synth, voice, sentence, gate);
      if (outcome.kind === "end") continue;
      if (outcome.kind === "timeout") {
        deps.onError?.({ code: "timeout", message: TIMEOUT_TEXT });
        return { content: TIMEOUT_TEXT, isError: true };
      }
      if (outcome.kind === "error") {
        const message = `Speech failed: ${outcome.error}.`;
        deps.onError?.({ code: "speech-failed", message });
        return { content: message, isError: true };
      }
      if (outcome.kind === "off") return { content: VOICE_OFF_TEXT, isError: true };
      return { content: STOPPED_TEXT, isError: true };
    }
    return { content: '{"spoken":true}' };
  }

  return { synthesis: () => synthesis, pick, wait, speak };
}
