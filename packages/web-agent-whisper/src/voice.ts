import type {
  ActiveSpeaker,
  AgentVoice,
  AgentVoiceDeps,
  AgentVoiceLabels,
  AgentVoiceOptions,
} from "./types.js";
import { folderUrl } from "./audio-utils.js";
import { DEFAULT_AGENT_VOICE_LABELS } from "./labels.js";
import { voiceLinks } from "./links.js";
import { badgeOf, findLanguage, languageName } from "./speech-languages.js";
import type { VoiceModel } from "./runtime.types.js";
import { createSay } from "./voice-say.js";
import { createVoiceSelector } from "./voice-select.js";
import { createSystemVoice } from "./voice-system.js";
import type { VoiceRecord } from "./voice.types.js";
import { createVoiceCache } from "./voice-voices.js";
import { createVoiceVolume, volumeValue } from "./voice-volume.js";
import { gainOf } from "./audio-player.js";
import { hiddenLanguagePrompt, preferredLanguageText } from "./voice-prompt.js";
import { createVoiceState } from "./voice-state.js";

const DEFAULT_BASE_URL = "/web-agent-whisper/";

export function createAgentVoice(options: AgentVoiceOptions, deps: AgentVoiceDeps): AgentVoice {
  const labels: AgentVoiceLabels = { ...DEFAULT_AGENT_VOICE_LABELS, ...(options.labels ?? {}) };
  const defaultOn = options.defaultOn ?? false;
  const rate = options.rate ?? 1;
  const pitch = options.pitch ?? 1;
  const maxChars = options.maxChars ?? 500;
  const sentenceTimeoutMs = options.sentenceTimeoutMs ?? 15000;
  const defaultVolume = volumeValue(options.volume, 100);

  const state = createVoiceState(defaultOn);
  const volume = createVoiceVolume(defaultVolume);
  /** Gives the page player the loudness of the active chat. */
  function applyVolume(): void {
    deps.player().setVolume(volume.current());
  }
  const listeners = new Set<() => void>();
  let activeSpeaker: ActiveSpeaker | null = null;
  // A load asked for by the user (or Live) before models.json was read. Opening a chat never sets this.
  let loadPending = false;
  // True while Live runs for this voice. Separate from state's hold, which a speaker press clears.
  let live = false;
  // True while Live runs with instructions (its `prompt` is not ""): the Live reminder may speak up.
  let liveRemind = false;

  function notify(): void {
    for (const listener of [...listeners]) listener();
  }

  // Kokoro unless the host sets `kokoro: false`. `undefined` or `true` uses the default folders.
  const kokoroOpts =
    options.kokoro === false ? null : options.kokoro === true || options.kokoro === undefined ? {} : options.kokoro;
  // Without a top-level folder, fall back to the Kokoro option's folder before the default.
  const fallbackBase =
    kokoroOpts?.baseUrl !== undefined ? folderUrl(kokoroOpts.baseUrl, deps.baseURI()) : folderUrl(DEFAULT_BASE_URL, deps.baseURI());
  const base = options.baseUrl !== undefined ? folderUrl(options.baseUrl, deps.baseURI()) : fallbackBase;
  const modelUrl =
    options.modelUrl !== undefined
      ? folderUrl(options.modelUrl, deps.baseURI())
      : options.baseUrl !== undefined
        ? folderUrl(`${base}models/`, deps.baseURI())
        : kokoroOpts?.modelUrl !== undefined
          ? folderUrl(kokoroOpts.modelUrl, deps.baseURI())
          : folderUrl(`${fallbackBase}models/`, deps.baseURI());
  const wasmUrl =
    options.wasmUrl !== undefined
      ? folderUrl(options.wasmUrl, deps.baseURI())
      : options.baseUrl !== undefined
        ? folderUrl(`${base}ort/`, deps.baseURI())
        : kokoroOpts?.wasmUrl !== undefined
          ? folderUrl(kokoroOpts.wasmUrl, deps.baseURI())
          : folderUrl(`${fallbackBase}ort/`, deps.baseURI());

  /** The folders of one runtime: the kokoro option's own folders win, then the top-level ones. */
  function folders(o: { baseUrl?: string; modelUrl?: string; wasmUrl?: string } | null): { modelUrl: string; wasmUrl: string } {
    if (!o || (o.baseUrl === undefined && o.modelUrl === undefined && o.wasmUrl === undefined)) {
      return { modelUrl, wasmUrl };
    }
    const b = o.baseUrl === undefined ? null : folderUrl(o.baseUrl, deps.baseURI());
    const m = o.modelUrl !== undefined ? folderUrl(o.modelUrl, deps.baseURI()) : b ? folderUrl(`${b}models/`, deps.baseURI()) : modelUrl;
    const w = o.wasmUrl !== undefined ? folderUrl(o.wasmUrl, deps.baseURI()) : b ? folderUrl(`${b}ort/`, deps.baseURI()) : wasmUrl;
    return { modelUrl: m, wasmUrl: w };
  }

  function speakerOf(model: VoiceModel): string | undefined {
    return (model.runtime === "kokoro" ? kokoroOpts?.voice : undefined) ?? options.voices?.[model.id]?.speaker;
  }

  const selector = createVoiceSelector({
    modelUrl,
    language: options.language,
    languages: options.languages,
    runtimes: options.runtimes ?? [],
    readManifest: (modelUrl) => deps.readManifest(modelUrl),
    documentLang: () => deps.documentLang(),
    // `kokoro: false` turns Kokoro off even when a host passes kokoroRuntime().
    accept: (m) => !(m.runtime === "kokoro" && kokoroOpts === null),
    context: (m) => {
      const f = m.runtime === "kokoro" ? folders(kokoroOpts) : { modelUrl, wasmUrl };
      const speaker = speakerOf(m);
      return { ...f, ...(speaker === undefined ? {} : { speaker }) };
    },
  });

  function isOn(sessionId: string): boolean {
    return state.isOn(sessionId);
  }

  /** The language of the system voice when no voice model is chosen: today's rule. */
  function systemLanguage(): string {
    return options.lang?.trim() || deps.documentLang().trim() || "en-US";
  }

  const system = createSystemVoice({
    getSynthesis: () => deps.getSynthesis(),
    createUtterance: (text) => deps.createUtterance(text),
    setTimeout: (fn, ms) => deps.setTimeout(fn, ms),
    clearTimeout: (id) => deps.clearTimeout(id),
    rate,
    pitch,
    sentenceTimeoutMs,
    ...(options.voice === undefined ? {} : { voice: options.voice }),
    language: systemLanguage,
    isOn,
    volume: () => gainOf(volume.current()),
    ...(options.onError === undefined ? {} : { onError: options.onError }),
    onChange: notify,
  });

  const voices = createVoiceCache({
    context: (m) => selector.contextOf(m),
    runtimeOf: (m) => selector.runtimeOf(m),
    player: () => {
      const p = deps.player();
      p.setVolume(volume.current()); // also for a context made at this first play
      return p;
    },
    setTimeout: (fn, ms) => deps.setTimeout(fn, ms),
    clearTimeout: (id) => deps.clearTimeout(id),
    rate,
    ...(options.onError === undefined ? {} : { onError: options.onError }),
    onChange: () => notify(),
  });

  function hasVoice(): boolean {
    return selector.models().length > 0;
  }

  function systemVoice(): boolean {
    return system.pick(systemLanguage()) !== null;
  }

  function chosenRecord(): VoiceRecord | null {
    const m = selector.model();
    return m ? voices.get(m.id) ?? null : null;
  }

  /** Starts loading the chosen voice, when the voice is on in the active chat. Nothing for a chat that is closed. */
  function startChosenLoad(restart: boolean): void {
    if (!isOn(state.active())) {
      loadPending = false;
      return;
    }
    const m = selector.model();
    if (!m) {
      loadPending = true;
      return;
    }
    loadPending = false;
    voices.load(voices.acquire(m), restart).catch(() => undefined);
  }

  function stopIfOff(sessionId: string): void {
    if (!isOn(sessionId) && activeSpeaker?.sessionId === sessionId) activeSpeaker.stop("off");
    if (!isOn(state.active())) loadPending = false;
  }

  function setOn(sessionId: string, on: boolean): void {
    const was = isOn(sessionId);
    state.choose(sessionId, on);
    stopIfOff(sessionId);
    // Nothing loads for a chat that is not open.
    if (on && !was && sessionId === state.active()) startChosenLoad(true);
    notify();
  }

  /** Live turns the voice on for its own time. The stored choice does not change. */
  function hold(sessionId: string, remind = false): void {
    const was = isOn(sessionId);
    live = true;
    liveRemind = remind;
    state.hold(sessionId);
    // The voice can be on with nothing loaded yet, because opening a chat loads nothing.
    const rec = chosenRecord();
    if (!was || !rec || rec.state === "idle") startChosenLoad(true);
    notify();
  }

  function release(sessionId: string): void {
    live = false;
    liveRemind = false;
    state.release(sessionId);
    stopIfOff(sessionId);
    notify();
  }

  function pick(): void {
    // Until models.json is read, allow a press even without a system voice (loadPending starts the load later).
    if (!hasVoice() && !systemVoice() && selector.isRead()) return;
    setOn(state.active(), !isOn(state.active()));
  }

  /** The user chose a voice language: save it, turn the voice on, and load its voice. Never stops a sentence. */
  function chooseLanguage(code: string): void {
    selector.set(code);
    const sessionId = state.active();
    if (!isOn(sessionId)) setOn(sessionId, true);
    else startChosenLoad(true); // Live holds the voice on: the new choice counts from the next sentence
    notify();
  }

  /** The badge of the voice language; none with fewer than 2 languages. */
  function badge(): { badge: string; badgeLabel: string } | Record<string, never> {
    const code = selector.languages().length > 0 ? selector.current() : undefined;
    return code === undefined ? {} : { badge: badgeOf(code), badgeLabel: languageName(code) };
  }

  const say = createSay({
    selector,
    voices,
    system,
    maxChars,
    systemLanguage: () => systemLanguage(),
    isOn: (sessionId) => isOn(sessionId),
    active: () => state.active(),
    liveReminder: () => live && liveRemind && isOn(state.active()),
    setActive: (speaker) => {
      activeSpeaker = speaker;
    },
    setTimeout: (fn, ms) => deps.setTimeout(fn, ms),
    clearTimeout: (id) => deps.clearTimeout(id),
  });

  // The one read of models.json: it brings the voice languages, the menu and the runtime hints.
  void selector.read().then(
    () => {
      if (loadPending) {
        loadPending = false;
        if (isOn(state.active())) startChosenLoad(true);
      }
      notify();
    },
    () => undefined, // no unhandled rejection; the next say reads again
  );

  const toggle: AgentVoice["toggle"] = {
    id: "agent-voice",
    label: labels.off,
    icon: "volume_off",
    view() {
      const b = badge();
      if (isOn(state.active())) {
        const rec = chosenRecord();
        if (rec && rec.state === "loading") {
          const pct = rec.percent;
          const text = labels.loading.replace("{pct}", String(pct));
          return { icon: "volume_up", label: text, tooltip: text, progress: pct, ...b };
        }
        return { icon: "volume_up", label: labels.on, tooltip: labels.on, ...b };
      }
      if (!hasVoice() && !systemVoice() && selector.isRead()) {
        return {
          icon: "volume_off",
          label: labels.unavailable,
          disabled: true,
          tooltip: labels.unavailable,
        };
      }
      return { icon: "volume_off", label: labels.off, tooltip: labels.off, ...b };
    },
    pick,
    hasPending: () => false,
    onUserPrompt: ({ parts }) => {
      const code = selector.chosen();
      if (code === undefined) return undefined; // only after the user chose a language in this chat
      const text = options.languagePrompt ?? preferredLanguageText(code);
      if (text === "") return undefined; // the host switched the text off
      return hiddenLanguagePrompt(text, parts);
    },
    contextChoices() {
      if (live) return [];
      const langs = selector.languages();
      const current = selector.current();
      const checked = current === undefined ? undefined : findLanguage(langs, current);
      return langs.map((code) => ({
        id: code, label: languageName(code), badge: badgeOf(code), checked: code === checked,
      }));
    },
    pickContext(id) {
      if (live) return;
      chooseLanguage(id);
    },
    contextRange() {
      return {
        label: labels.volume,
        icon: "volume_up",
        value: volume.current(),
        min: 0,
        max: 100,
        step: 5,
        format: (v: number) => `${Math.round(v)} %`,
        set(value, done) {
          volume.set(value, done);
          applyVolume();
        },
      };
    },
    subscribe(listener) {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
    attachPreferences(prefs) {
      state.attach(prefs);
      selector.attach(prefs);
      volume.attach(prefs);
    },
    // Opening a chat loads nothing, also when its voice is on. `say`, a press that turns
    // the voice on, and Live start the load.
    onSessionChange(sessionId) {
      // A sentence that is being made for the old chat is not spoken in the new one.
      if (activeSpeaker && activeSpeaker.sessionId !== sessionId) activeSpeaker.stop("dispose");
      loadPending = false;
      state.open(sessionId);
      volume.open(sessionId);
      applyVolume();
      notify();
    },
    // Closing the session stops a sentence that is speaking and settles its `say` call as
    // "Stopped.". It also ends this voice's workers, except an engine another voice on the page
    // shares; the next sentence loads again from the browser cache. Listeners and state stay.
    dispose() {
      activeSpeaker?.stop("dispose");
      voices.dispose();
    },
  };

  const voice: AgentVoice = { toggle, sayTool: say.plain, toolProvider: say.provider, isOn, setOn };
  voiceLinks.set(voice, { hold, release });
  return voice;
}
