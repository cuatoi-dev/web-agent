import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  buildTools, HIDDEN_PROMPT_TEXT_KEY, readHiddenPromptText, runHooks, toHookArray,
} from "@cuatoi/web-agent-core";
import type { SessionPreferences, ToolContext } from "@cuatoi/web-agent-core";
import { createAgentVoice } from "./voice.js";
import { voiceLinks } from "./links.js";
import { resetSpeechQueue } from "./voice-queue.js";
import { VOICE_LANGUAGE_KEY } from "./voice-select.js";
import { englishName, preferredLanguageText } from "./voice-prompt.js";
import { createVoiceCache } from "./voice-voices.js";
import type { VoiceContext, VoiceEngine, VoiceModel, VoiceRuntime } from "./runtime.types.js";
import type { PageManifest } from "./speech.types.js";
import type { AgentVoiceOptions, SpeechSynthesisLike, SpeechUtteranceLike, SpeechVoiceLike } from "./types.js";

const EN: VoiceModel = { id: "kitten-nano-en", runtime: "fake", dir: "kitten-nano-en", languages: ["en"], files: {} };
const VI: VoiceModel = { id: "pocket-vi", runtime: "fake", dir: "pocket-vi", languages: ["vi"], files: {} };
const ZH: VoiceModel = { id: "pocket-zh", runtime: "fake", dir: "pocket-zh", languages: ["zh"], files: {} };
const V_EN: SpeechVoiceLike = { name: "English (US)", lang: "en-US", localService: true };
const V_VI: SpeechVoiceLike = { name: "Tiếng Việt", lang: "vi-VN", localService: true };
const OK = { content: '{"spoken":true}' };
const STOPPED = { content: "Stopped.", isError: true };
const UNAVAILABLE = { content: "Speech is not available on this computer.", isError: true };

class FakeEngine implements VoiceEngine {
  loads = 0;
  disposed = 0;
  made: string[] = [];
  speeds: number[] = [];
  manual = false;
  percent = 0;
  percentListener: ((pct: number) => void) | null = null;
  failure: string | null = null;
  hold = false;
  private resolveLoad: (() => void) | null = null;
  private rejectLoad: ((e: Error) => void) | null = null;
  private finish: Array<() => void> = [];
  constructor(readonly model: VoiceModel, readonly ctx: VoiceContext) {}
  emitPercent(pct: number): void {
    this.percent = pct;
    this.percentListener?.(pct);
  }
  load(onPercent: (pct: number) => void): Promise<void> {
    this.loads += 1;
    this.percentListener = onPercent;
    onPercent(0);
    if (this.failure) return Promise.reject(new Error(this.failure));
    if (this.manual) {
      return new Promise<void>((resolve, reject) => {
        this.resolveLoad = () => { onPercent(100); resolve(); };
        this.rejectLoad = reject;
      });
    }
    onPercent(100);
    return Promise.resolve();
  }
  releaseLoad(): void {
    this.resolveLoad?.();
    this.resolveLoad = null;
  }
  failLoad(reason: string): void {
    this.failure = reason;
    this.rejectLoad?.(new Error(reason));
    this.rejectLoad = null;
  }
  make(sentence: string, { speed, signal }: { speed: number; signal: AbortSignal }): Promise<{ samples: Float32Array; sampleRate: number }> {
    this.made.push(sentence);
    this.speeds.push(speed);
    if (!this.hold) return Promise.resolve({ samples: new Float32Array([0.5]), sampleRate: 24000 });
    return new Promise((resolve, reject) => {
      const onAbort = (): void => {
        signal.removeEventListener("abort", onAbort);
        reject(new Error("aborted"));
      };
      signal.addEventListener("abort", onAbort, { once: true });
      this.finish.push(() => {
        signal.removeEventListener("abort", onAbort);
        resolve({ samples: new Float32Array([0.5]), sampleRate: 24000 });
      });
    });
  }
  finishMake(): void {
    this.finish.shift()?.();
  }
  dispose(): void {
    this.disposed += 1;
  }
}

function manifest(tts: VoiceModel[]): PageManifest {
  return { stt: [], tts, vadFile: null, runtimes: {} };
}

/** One page load with a private preference store per chat; `select` swaps the active chat. */
function setup(
  options: AgentVoiceOptions = {},
  over: {
    tts?: VoiceModel[];
    manifest?: PageManifest | null | Promise<PageManifest | null>;
    readManifest?: () => PageManifest | null | Promise<PageManifest | null>;
    voices?: SpeechVoiceLike[];
    documentLang?: string;
    manual?: boolean;
  } = {},
) {
  const engines: FakeEngine[] = [];
  const runtime: VoiceRuntime = {
    id: "fake",
    createVoice(model, ctx) {
      const e = new FakeEngine(model, ctx);
      e.manual = over.manual === true;
      engines.push(e);
      return e;
    },
  };
  const chats = new Map<string, Record<string, unknown>>();
  let active = "A";
  const prefs: SessionPreferences & { select(id: string): void } = {
    get(key) { return chats.get(active)?.[key]; },
    set(key, value) {
      const c = chats.get(active) ?? {};
      if (value === undefined) delete c[key];
      else c[key] = value;
      chats.set(active, c);
    },
    select(id) { active = id; },
  };
  const voices = over.voices ?? [V_EN, V_VI];
  const spoken: SpeechUtteranceLike[] = [];
  const cancel = vi.fn();
  const synthesis: SpeechSynthesisLike = {
    getVoices: () => voices,
    speak: vi.fn((u: SpeechUtteranceLike) => { spoken.push(u); }),
    cancel,
    addEventListener: () => undefined,
    removeEventListener: () => undefined,
  };
  const played: Array<{ samples: Float32Array; sampleRate: number }> = [];
  const onError = vi.fn();
  const voice = createAgentVoice({ onError, ...options, runtimes: options.runtimes ?? [runtime] }, {
    getSynthesis: () => synthesis,
    createUtterance: (text) => ({ text, voice: null, lang: "", rate: 1, pitch: 1, volume: 1, onend: null, onerror: null }),
    documentLang: () => over.documentLang ?? "en-US",
    setTimeout: (fn, ms) => setTimeout(fn, ms),
    clearTimeout: (id) => clearTimeout(id),
    baseURI: () => "https://shop.test/app/",
    readManifest: () => (over.readManifest ? over.readManifest() : over.manifest === undefined ? manifest(over.tts ?? [EN, VI]) : over.manifest),
    player: () => ({ play: (samples, sampleRate) => { played.push({ samples, sampleRate }); return Promise.resolve({ kind: "end" }); }, setVolume: () => undefined }),
  });
  voice.toggle.attachPreferences?.(prefs);
  voice.toggle.onSessionChange?.("A");
  const ctx = (sessionId = "A", signal = new AbortController().signal): ToolContext => ({ app: {}, signal, sessionId });
  const say = (text: string, model?: string, sessionId = "A") =>
    voice.sayTool.execute(model === undefined ? { text } : { text, model }, ctx(sessionId));
  const engineOf = (id: string) => engines.find((e) => e.model.id === id);
  return { voice, engines, engineOf, prefs, played, spoken, cancel, onError, say, ctx, runtime };
}

const flush = async (): Promise<void> => {
  for (let i = 0; i < 8; i++) await Promise.resolve();
};

let warn: ReturnType<typeof vi.spyOn>;
beforeEach(() => { warn = vi.spyOn(console, "warn").mockImplementation(() => undefined); });
afterEach(() => { resetSpeechQueue(); vi.restoreAllMocks(); });

describe("voice languages: badge and menu", () => {
  it("shows the languages of the voice models with a badge, and choosing one saves it, turns the voice on and loads it", async () => {
    const s = setup({}, { tts: [EN, VI] });
    expect(s.voice.toggle.view?.()).toEqual({
      icon: "volume_off", label: "Turn on agent voice", tooltip: "Turn on agent voice", badge: "EN", badgeLabel: "English",
    });
    expect(s.voice.toggle.contextChoices?.()).toEqual([
      { id: "en", label: "English", badge: "EN", checked: true },
      { id: "vi", label: "Tiếng Việt", badge: "VI", checked: false },
    ]);
    const vi = s.engineOf("pocket-vi");
    void s.voice.toggle.pickContext?.("vi");
    expect(s.prefs.get(VOICE_LANGUAGE_KEY)).toBe("vi");
    expect(s.prefs.get("agent-voice.on")).toBe(true);
    expect(s.voice.isOn("A")).toBe(true);
    const rec = s.engineOf("pocket-vi")!;
    expect(rec).toBeDefined();
    expect(rec.ctx).toEqual({ modelUrl: "https://shop.test/web-agent-whisper/models/", wasmUrl: "https://shop.test/web-agent-whisper/ort/" });
    expect(rec.loads).toBe(1);
    void vi;
    await flush();
    // loaded: no ring, voice on, badge VI
    expect(s.voice.toggle.view?.()).toEqual({
      icon: "volume_up", label: "Turn off agent voice", tooltip: "Turn off agent voice", badge: "VI", badgeLabel: "Tiếng Việt",
    });
    expect(s.voice.toggle.contextChoices?.().find((c) => c.checked)?.id).toBe("vi");
  });

  it("shows the load percent with the badge while the chosen voice loads", async () => {
    const s = setup({}, { tts: [EN, VI], manual: true });
    s.voice.toggle.pickContext?.("vi");
    expect(s.voice.toggle.view?.()).toMatchObject({ icon: "volume_up", progress: 0, badge: "VI", badgeLabel: "Tiếng Việt" });
    const vi = s.engineOf("pocket-vi")!;
    vi.emitPercent(48);
    expect(s.voice.toggle.view?.()).toEqual({
      icon: "volume_up",
      label: "Turn off agent voice. Loading natural voice: 48%",
      tooltip: "Turn off agent voice. Loading natural voice: 48%",
      progress: 48,
      badge: "VI",
      badgeLabel: "Tiếng Việt",
    });
    vi.releaseLoad();
    await flush();
    expect(s.voice.toggle.view?.()).toEqual({
      icon: "volume_up", label: "Turn off agent voice", tooltip: "Turn off agent voice", badge: "VI", badgeLabel: "Tiếng Việt",
    });
  });

  it("offers no badge and no menu with one language, and uses the document language's voice", () => {
    const s = setup({}, { tts: [VI], documentLang: "vi-VN" });
    expect(s.voice.toggle.view?.().badge).toBeUndefined();
    expect(s.voice.toggle.contextChoices?.()).toEqual([]);
    expect(s.voice.toggle.view?.().icon).toBe("volume_off");
  });

  it("the languages option filters and orders the menu, and warns once for an unknown code", () => {
    const s = setup({ languages: ["vi", "en"] }, { tts: [EN, VI, ZH] });
    expect(s.voice.toggle.contextChoices?.().map((c) => c.id)).toEqual(["vi", "en"]);
    warn.mockClear();
    // one language left: no menu and no badge, as on the microphone (task 003)
    const single = setup({ languages: ["en", "zz"] }, { tts: [EN, VI] });
    expect(single.voice.toggle.contextChoices?.()).toEqual([]);
    expect(single.voice.toggle.view?.().badge).toBeUndefined();
    expect(String(warn.mock.calls[0]?.[0])).toContain('no voice model with a runtime on this page has it');
    expect(String(warn.mock.calls[0]?.[0])).toContain('"zz"');
  });

  it("without a voice runtime the console names the runtime and the import", () => {
    const engines: VoiceEngine[] = [];
    void engines;
    const voice = createAgentVoice({}, {
      getSynthesis: () => null,
      createUtterance: () => { throw new Error("not used"); },
      documentLang: () => "en-US",
      setTimeout: (fn, ms) => setTimeout(fn, ms),
      clearTimeout: (id) => clearTimeout(id),
      baseURI: () => "https://shop.test/",
      readManifest: () => manifest([{ ...EN, runtime: "kitten" }]),
      player: () => ({ play: () => Promise.resolve({ kind: "end" as const }), setVolume: () => undefined }),
    });
    expect(String(warn.mock.calls[0]?.[0])).toContain('models.json has voice models for the runtime "kitten"');
    expect(String(warn.mock.calls[0]?.[0])).toContain("import { kittenRuntime } from \"@cuatoi/web-agent-whisper/kitten\"");
    expect(String(warn.mock.calls[0]?.[0])).toContain("npm install kokoro-js@1.2.1");
    expect(voice.toggle.view?.().disabled).toBe(true);
  });
});

describe("voice languages: speaking", () => {
  it("say uses the chosen language's voice, and the next choice counts from the next sentence", async () => {
    const s = setup({}, { tts: [EN, VI] });
    s.voice.toggle.pickContext?.("vi");
    await flush();
    const vi = s.engineOf("pocket-vi")!;
    vi.hold = true;
    const first = s.say("Xin chào.");
    await flush();
    expect(vi.made).toEqual(["Xin chào."]);
    // a new choice while the sentence is being made does not stop it
    s.voice.toggle.pickContext?.("en");
    await flush();
    expect(s.engineOf("kitten-nano-en")?.loads).toBe(1);
    vi.finishMake();
    await expect(first).resolves.toEqual(OK);
    await expect(s.say("Hello.")).resolves.toEqual(OK);
    expect(s.engineOf("kitten-nano-en")!.made).toEqual(["Hello."]);
    expect(vi.disposed).toBe(0);
  });

  it("say with another model uses it once; an unknown one returns the list and speaks nothing", async () => {
    const s = setup({}, { tts: [EN, VI] });
    s.voice.setOn("A", true);
    await expect(s.say("Xin chào.", "pocket-vi")).resolves.toEqual(OK);
    expect(s.engineOf("pocket-vi")!.made).toEqual(["Xin chào."]);
    await expect(s.say("Hello.")).resolves.toEqual(OK);
    expect(s.engineOf("kitten-nano-en")!.made).toEqual(["Hello."]);
    const bad = await s.say("Hm.", "nope");
    expect(bad).toEqual({ content: "Unknown voice model. Use one of: kitten-nano-en, pocket-vi.", isError: true });
    expect(s.engineOf("nope")).toBeUndefined();
    expect(s.engineOf("kitten-nano-en")!.made).toHaveLength(1);
  });

  it("with two voices the provider's say has the enum and the id: language description; sayTool never has model", async () => {
    const s = setup({}, { tts: [EN, VI, ZH] });
    const tools = await s.voice.toolProvider.load();
    expect(tools).toHaveLength(1);
    const def = tools[0];
    expect(def.name).toBe("say");
    const { tools: built } = buildTools({ app: {} } as ToolContext, [def]);
    const props = (built[0].input_schema as { properties: Record<string, { enum?: string[]; description?: string }> }).properties;
    expect(props.model.enum).toEqual(["kitten-nano-en", "pocket-vi", "pocket-zh"]);
    expect(props.model.description).toContain("kitten-nano-en: English");
    expect(props.model.description).toContain("pocket-vi: Vietnamese,");
    expect(props.model.description).toContain("pocket-zh: Chinese (write names and terms in Chinese where a common Chinese word exists, and numbers in the usual Chinese way)");
    const plain = buildTools({ app: {} } as ToolContext, [s.voice.sayTool]);
    expect((plain.tools[0].input_schema as { properties: Record<string, unknown> }).properties.model).toBeUndefined();
  });

  it("with one voice or no models.json, the provider's say has no model parameter", async () => {
    const one = setup({}, { tts: [EN] });
    const t1 = buildTools({ app: {} } as ToolContext, await one.voice.toolProvider.load());
    expect((t1.tools[0].input_schema as { properties: Record<string, unknown> }).properties.model).toBeUndefined();
    const none = setup({}, { manifest: null });
    const t2 = buildTools({ app: {} } as ToolContext, await none.voice.toolProvider.load());
    expect((t2.tools[0].input_schema as { properties: Record<string, unknown> }).properties.model).toBeUndefined();
  });

  it("a voice that cannot load falls back to the system voice of the model's language", async () => {
    const s = setup({}, { tts: [EN, VI], voices: [V_EN, V_VI], manual: true });
    s.voice.setOn("A", true);
    const p = s.say("Xin chào.", "pocket-vi");
    await flush();
    const vi = s.engineOf("pocket-vi")!;
    vi.failLoad("voices_en.npz: HTTP 404");
    await flush();
    expect(s.spoken[0]?.voice?.name).toBe("Tiếng Việt");
    expect(s.spoken[0]?.lang).toBe("vi-VN");
    s.spoken[0].onend?.();
    await expect(p).resolves.toEqual(OK);
    expect(s.onError.mock.calls.filter(([e]) => e.code === "voice-load")).toHaveLength(1);
    expect(warn.mock.calls.filter(([m]) => String(m).includes("could not load"))).toHaveLength(1);
    // failed: a later say starts no new attempt and falls back again
    const again = s.say("Lại.", "pocket-vi");
    await flush();
    s.spoken[1].onend?.();
    await expect(again).resolves.toEqual(OK);
    expect(vi.loads).toBe(1);
    expect(s.spoken).toHaveLength(2);
  });

  it("say waits for the one read of models.json, and a stop during the read settles as Stopped", async () => {
    let release!: (m: PageManifest) => void;
    const pending = new Promise<PageManifest>((resolve) => { release = resolve; });
    const s = setup({}, { manifest: pending });
    s.voice.setOn("A", true);
    const p = s.say("Hello.");
    await flush();
    expect(s.engines).toHaveLength(0);
    expect(s.spoken).toHaveLength(0);
    release(manifest([EN]));
    await expect(p).resolves.toEqual(OK);
    expect(s.engines).toHaveLength(1);
    expect(s.engines[0].made).toEqual(["Hello."]);
    expect(s.spoken).toHaveLength(0);

    let release2!: (m: PageManifest) => void;
    const pending2 = new Promise<PageManifest>((resolve) => { release2 = resolve; });
    const t = setup({}, { manifest: pending2 });
    t.voice.setOn("A", true);
    const c = new AbortController();
    const q = t.voice.sayTool.execute({ text: "Hi." }, t.ctx("A", c.signal));
    await flush();
    c.abort();
    await expect(q).resolves.toEqual(STOPPED);
    release2(manifest([EN]));
    await flush();
    expect(t.engines.flatMap((e) => e.made)).toEqual([]);
    expect(t.spoken).toHaveLength(0);
  });

  it("dispose ends this voice's engine, and the next sentence loads it again", async () => {
    const s = setup({}, { tts: [EN] });
    s.voice.setOn("A", true);
    const first = s.engines[0];
    expect(first.loads).toBe(1);
    await expect(s.say("One.")).resolves.toEqual(OK);
    s.voice.toggle.dispose?.();
    expect(first.disposed).toBe(1);
    await expect(s.say("Two.")).resolves.toEqual(OK);
    expect(s.engines).toHaveLength(2);
    expect(s.engines[1].loads).toBe(1);
    expect(s.engines[1].made).toEqual(["Two."]);
  });

  it("a voice a running say waits for is not replaced while a third voice loads", async () => {
    const s = setup({}, { tts: [EN, VI, ZH], manual: true });
    s.voice.setOn("A", true);
    const first = s.say("One.", "kitten-nano-en");
    await flush();
    s.engineOf("kitten-nano-en")!.releaseLoad();
    await expect(first).resolves.toEqual(OK);
    const viSay = s.say("Xin chào.", "pocket-vi");
    await flush();
    const vi = s.engineOf("pocket-vi")!;
    expect(vi.loads).toBe(1);
    s.voice.toggle.pickContext?.("zh"); // a third voice loads while the Vietnamese say waits
    await flush();
    expect(vi.disposed).toBe(0);
    expect(s.engineOf("kitten-nano-en")!.disposed).toBe(1);
    vi.releaseLoad();
    await expect(viSay).resolves.toEqual(OK);
    expect(warn.mock.calls.filter(([m]) => String(m).includes("could not load"))).toHaveLength(0);
    expect(s.onError.mock.calls.filter(([e]) => e.code === "voice-load")).toHaveLength(0);
  });

  it("failed and no system voice in that language: Speech is not available", async () => {
    const s = setup({}, { tts: [EN, VI], voices: [V_EN], manual: true });
    s.voice.setOn("A", true);
    const p = s.say("Xin chào.", "pocket-vi");
    await flush();
    const vi = s.engineOf("pocket-vi")!;
    vi.failLoad("HTTP 404");
    await flush();
    await expect(p).resolves.toEqual(UNAVAILABLE);
    expect(s.spoken).toHaveLength(0);
  });
});

describe("voice languages: at most two voices", () => {
  it("the third voice disposes the one unused longest, and never one that is speaking", async () => {
    const s = setup({}, { tts: [EN, VI, ZH] });
    s.voice.setOn("A", true);
    await s.say("One.", "kitten-nano-en");
    await s.say("Two.", "pocket-vi");
    const en = s.engineOf("kitten-nano-en")!;
    const vi = s.engineOf("pocket-vi")!;
    await s.say("Three.", "pocket-zh");
    expect(en.disposed).toBe(1);
    expect(vi.disposed).toBe(0);
    expect(s.engineOf("pocket-zh")!.disposed).toBe(0);
  });

  it("a speaking voice is not disposed when a third voice loads", async () => {
    const runtime: VoiceRuntime = {
      id: "fake",
      createVoice: (m: VoiceModel) => new FakeEngine(m, { modelUrl: "https://s.test/m/", wasmUrl: "https://s.test/o/" }),
    };
    const cache2 = createVoiceCache({
      context: () => ({ modelUrl: "https://s.test/m/", wasmUrl: "https://s.test/o/" }),
      runtimeOf: () => runtime,
      player: () => ({ play: () => Promise.resolve({ kind: "end" }), setVolume: () => undefined }),
      rate: 1,
      onChange: () => undefined,
    });
    const a = cache2.acquire({ ...EN, id: "a" });
    await cache2.load(a);
    cache2.touch(a);
    const b = cache2.acquire({ ...EN, id: "b" });
    await cache2.load(b);
    cache2.touch(b);
    // a is speaking (a make stays in work) while c loads
    a.speaking = true;
    const c = cache2.acquire({ ...EN, id: "c" });
    expect(cache2.get("b")).toBeUndefined();
    expect(cache2.get("a")).toBeDefined();
    expect(cache2.get("c")).toBe(c);
  });
});

describe("voice languages: preferences, hidden text and Live", () => {
  it("the choice is per chat and survives a reload; another chat keeps its own", () => {
    const s = setup({}, { tts: [EN, VI] });
    s.voice.toggle.pickContext?.("vi");
    expect(s.prefs.get(VOICE_LANGUAGE_KEY)).toBe("vi");
    s.prefs.select("B");
    s.voice.toggle.onSessionChange?.("B");
    expect(s.voice.toggle.contextChoices?.().find((c) => c.checked)?.id).toBe("en");
    expect(s.voice.toggle.view?.().badge).toBe("EN");
    s.prefs.select("A");
    s.voice.toggle.onSessionChange?.("A");
    expect(s.voice.toggle.view?.().badge).toBe("VI");
  });

  it("the preferred-language hidden text is added once beside Live's text, only after a choice, also with the voice off", async () => {
    const s = setup({}, { tts: [EN, VI] });
    const payload = { parts: [{ type: "text" as const, text: "hi" }], sessionId: "A", firstInChat: false, displayText: "hi" };
    expect(s.voice.toggle.onUserPrompt(payload as never)).toBeUndefined();
    s.voice.toggle.pickContext?.("vi");
    const own = s.voice.toggle.onUserPrompt(payload) as { parts: unknown[]; meta: Record<string, unknown> };
    const text = preferredLanguageText("vi");
    expect(text).toBe("# Preferred language\nThe user prefers Vietnamese (vi).\nWrite and speak in Vietnamese, unless the user asks for another language.");
    expect(readHiddenPromptText(own.meta)).toEqual([text]);
    expect(own.parts).toHaveLength(2);

    // beside Live's hidden text, with core's real hook runner: each once
    const liveHandler = (p: { parts: unknown[] }) => ({
      parts: [...p.parts, { type: "text" as const, text: "LIVE" }],
      meta: { [HIDDEN_PROMPT_TEXT_KEY]: "LIVE" },
    });
    const merged = await runHooks(
      { onUserPrompt: toHookArray([s.voice.toggle.onUserPrompt, liveHandler]) as never },
      "onUserPrompt",
      payload as never,
    ) as { parts: Array<{ text: string }>; meta?: Record<string, unknown> };
    expect(readHiddenPromptText(merged.meta)).toEqual([text, "LIVE"]);
    const all = merged.parts.map((p) => p.text);
    expect(all.filter((t) => t === text)).toHaveLength(1);
    expect(all.filter((t) => t === "LIVE")).toHaveLength(1);

    // voice off later: still added
    s.voice.setOn("A", false);
    expect(s.voice.toggle.onUserPrompt(payload as never)).toBeDefined();

    // another chat has no choice: nothing
    s.prefs.select("B");
    s.voice.toggle.onSessionChange?.("B");
    expect(s.voice.toggle.onUserPrompt({ ...payload, sessionId: "B" })).toBeUndefined();
  });

  it("languagePrompt replaces the text, and empty turns it off", () => {
    const custom = setup({ languagePrompt: "Speak Vietnamese." }, { tts: [EN, VI] });
    custom.voice.toggle.pickContext?.("vi");
    const out = custom.voice.toggle.onUserPrompt({ parts: [] }) as { meta: Record<string, unknown> };
    expect(readHiddenPromptText(out.meta)).toEqual(["Speak Vietnamese."]);
    const off = setup({ languagePrompt: "" }, { tts: [EN, VI] });
    off.voice.toggle.pickContext?.("vi");
    expect(off.voice.toggle.onUserPrompt({ parts: [] })).toBeUndefined();
  });

  it("the speaker's menu is locked during Live, also after toggling off and on, and opens again after release", async () => {
    const s = setup({}, { tts: [EN, VI] });
    await flush();
    expect(s.voice.toggle.contextChoices?.()).toHaveLength(2);
    const link = voiceLinks.get(s.voice)!;
    link.hold("A");
    expect(s.prefs.get("agent-voice.on")).toBeUndefined(); // a hold saves nothing
    expect(s.voice.toggle.contextChoices?.()).toEqual([]);

    // Turning the speaker off and on clears state's hold, not the Live lock.
    void s.voice.toggle.pick();
    expect(s.voice.isOn("A")).toBe(false);
    expect(s.voice.toggle.contextChoices?.()).toEqual([]);
    void s.voice.toggle.pick();
    expect(s.voice.isOn("A")).toBe(true);
    expect(s.voice.toggle.contextChoices?.()).toEqual([]);

    // A late pickContext from a menu opened before Live does nothing.
    s.voice.toggle.pickContext?.("vi");
    expect(s.prefs.get(VOICE_LANGUAGE_KEY)).toBeUndefined();
    expect(s.voice.toggle.contextChoices?.()).toEqual([]);
    await expect(s.say("Hello.")).resolves.toEqual(OK);
    expect(s.engineOf("kitten-nano-en")!.made).toEqual(["Hello."]);
    expect(s.engineOf("pocket-vi")).toBeUndefined();

    link.release("A");
    expect(s.voice.toggle.contextChoices?.()).toHaveLength(2);
    s.voice.toggle.pickContext?.("vi");
    expect(s.prefs.get(VOICE_LANGUAGE_KEY)).toBe("vi");
  });
});

describe("voice languages: chat change and the system voice", () => {
  it("a sentence being made for the old chat is not spoken in the new one", async () => {
    const s = setup({}, { tts: [EN, VI] });
    s.voice.toggle.pickContext?.("vi");
    await flush();
    const vi = s.engineOf("pocket-vi")!;
    vi.hold = true;
    const p = s.say("Xin chào.");
    await flush();
    s.prefs.select("B");
    s.voice.toggle.onSessionChange?.("B");
    await expect(p).resolves.toEqual(STOPPED);
    expect(s.played).toHaveLength(0);
  });

  it("a system-voice sentence stops at a chat change too", async () => {
    const s = setup({ runtimes: [] }, { manifest: manifest([]) });
    s.voice.toggle.onSessionChange?.("A");
    s.voice.setOn("A", true);
    const p = s.say("Hello there.");
    await flush();
    expect(s.spoken).toHaveLength(1);
    s.prefs.select("B");
    s.voice.toggle.onSessionChange?.("B");
    expect(s.cancel).toHaveBeenCalled();
    await expect(p).resolves.toEqual(STOPPED);
  });

  it("splits sentences in the voice's language", async () => {
    const s = setup({}, { tts: [ZH] });
    s.voice.setOn("A", true);
    await s.say("你好。世界！");
    // Chinese sentences: the segmenter gets "zh", and the engine gets one piece per sentence
    expect(s.engineOf("pocket-zh")!.made).toEqual(["你好。", "世界！"]);
  });

  it("englishName gives the English name of a language code", () => {
    expect(englishName("vi")).toBe("Vietnamese");
    expect(englishName("zh")).toBe("Chinese");
  });

  it("skips empty audio pieces without calling the player, and speaks the next piece", async () => {
    const play = vi.fn(() => Promise.resolve({ kind: "end" as const }));
    const runtime: VoiceRuntime = {
      id: "fake",
      createVoice: () => ({
        load: () => Promise.resolve(),
        make: (sentence) =>
          Promise.resolve({ samples: sentence === "!!!" ? new Float32Array(0) : new Float32Array([0.5]), sampleRate: 24000 }),
        dispose: () => undefined,
      }),
    };
    const cache = createVoiceCache({
      context: () => ({ modelUrl: "https://s.test/m/", wasmUrl: "https://s.test/o/" }),
      runtimeOf: () => runtime,
      player: () => ({ play, setVolume: () => undefined }),
      setTimeout: (fn, ms) => setTimeout(fn, ms),
      clearTimeout: (id) => clearTimeout(id),
      rate: 1,
      onChange: () => undefined,
    });
    const rec = cache.acquire(VI);
    await cache.load(rec);
    const gate = {
      signal: new AbortController().signal,
      stopped: new Promise<never>(() => undefined),
      reason: () => undefined,
      onStop: () => () => undefined,
      close: () => undefined,
    };
    const out = await cache.speak(rec, "!!! Xin chào.", "vi", gate);
    expect(out).toEqual(OK);
    expect(play).toHaveBeenCalledTimes(1);
  });

  it("press before models.json is read starts exactly one load after it finishes", async () => {
    let resolveRead: (m: PageManifest) => void = () => undefined;
    const pending = new Promise<PageManifest>((r) => { resolveRead = r; });
    const s = setup({}, { manifest: pending });
    await s.voice.toggle.pick();
    expect(s.engineOf("kitten-nano-en")).toBeUndefined();
    resolveRead(manifest([EN]));
    await flush();
    expect(s.engineOf("kitten-nano-en")?.loads).toBe(1);
  });

  it("press on and off before models.json is read starts no load", async () => {
    let resolveRead: (m: PageManifest) => void = () => undefined;
    const pending = new Promise<PageManifest>((r) => { resolveRead = r; });
    const s = setup({}, { manifest: pending });
    await s.voice.toggle.pick();
    await s.voice.toggle.pick();
    resolveRead(manifest([EN]));
    await flush();
    expect(s.engineOf("kitten-nano-en")).toBeUndefined();
  });

  it("an opened chat whose voice is on loads nothing after models.json is read", async () => {
    let resolveRead: (m: PageManifest) => void = () => undefined;
    const pending = new Promise<PageManifest>((r) => { resolveRead = r; });
    const s = setup({}, { manifest: pending });
    s.prefs.set("agent-voice.on", true);
    s.voice.toggle.onSessionChange?.("A");
    expect(s.voice.isOn("A")).toBe(true);
    resolveRead(manifest([EN]));
    await flush();
    expect(s.engineOf("kitten-nano-en")).toBeUndefined();
  });

  it("a hanging models.json times out after 2 s for toolProvider.load and say, falling back to the system voice", async () => {
    vi.useFakeTimers();
    try {
      let resolveRead: (m: PageManifest) => void = () => undefined;
      const pending = new Promise<PageManifest>((r) => { resolveRead = r; });
      const s = setup({}, { manifest: pending });
      s.voice.setOn("A", true);

      const loadPromise = s.voice.toolProvider.load();
      await vi.advanceTimersByTimeAsync(2000);
      const loadedTools = await loadPromise;
      expect(loadedTools).toHaveLength(1);
      expect((loadedTools[0].inputSchema as { shape?: Record<string, unknown> }).shape?.model).toBeUndefined();

      const sayPromise = s.voice.sayTool.execute({ text: "Hello fallback." }, s.ctx("A"));
      await vi.advanceTimersByTimeAsync(2000);
      await flush();
      expect(s.spoken).toHaveLength(1);
      expect(s.spoken[0].text).toBe("Hello fallback.");
      s.spoken[0].onend?.();
      await expect(sayPromise).resolves.toEqual(OK);

      // A late models.json still populates the voices and menu for the next sentence.
      resolveRead(manifest([EN, VI]));
      await flush();
      expect(s.voice.toggle.contextChoices?.()).toHaveLength(2);
    } finally {
      vi.useRealTimers();
    }
  });

  it("models.json folder falls back to kokoro.baseUrl and kokoro.modelUrl; top-level wins", () => {
    const readUrls: string[] = [];
    const baseDeps = {
      getSynthesis: () => null,
      createUtterance: (text: string) => ({ text, voice: null, lang: "", rate: 1, pitch: 1, volume: 1, onend: null, onerror: null }),
      documentLang: () => "en-US",
      setTimeout: (fn: () => void, ms: number) => setTimeout(fn, ms),
      clearTimeout: (id: ReturnType<typeof setTimeout>) => clearTimeout(id),
      baseURI: () => "https://shop.test/cat-store/",
      readManifest: (url: string) => { readUrls.push(url); return manifest([]); },
      player: () => ({ play: () => Promise.resolve({ kind: "end" as const }), setVolume: () => undefined }),
    };
    createAgentVoice({ kokoro: { baseUrl: "web-agent-whisper/" } }, baseDeps);
    createAgentVoice({ kokoro: { modelUrl: "custom/models/" } }, baseDeps);
    createAgentVoice({ baseUrl: "top/", kokoro: { baseUrl: "kokoro-dir/" } }, baseDeps);
    expect(readUrls).toEqual([
      "https://shop.test/cat-store/web-agent-whisper/models/",
      "https://shop.test/cat-store/custom/models/",
      "https://shop.test/cat-store/top/models/",
    ]);
  });

  it("before models.json is read, no system voice still shows off (enabled) and a press triggers load after read", async () => {
    let resolveRead: (m: PageManifest) => void = () => undefined;
    const pending = new Promise<PageManifest>((r) => { resolveRead = r; });
    const s = setup({}, { manifest: pending, voices: [] });
    const v = s.voice.toggle.view?.();
    expect(v?.disabled).toBeUndefined();
    expect(v?.icon).toBe("volume_off");
    await s.voice.toggle.pick();
    expect(s.voice.isOn("A")).toBe(true);
    resolveRead(manifest([EN]));
    await flush();
    expect(s.engineOf("kitten-nano-en")?.loads).toBe(1);
  });

  it("a saved language with no usable voice counts as no choice, speaks default, and stays saved", async () => {
    const s = setup({}, { tts: [EN] });
    s.prefs.set(VOICE_LANGUAGE_KEY, "vi");
    await flush();
    const payload = { parts: [{ type: "text" as const, text: "hi" }], sessionId: "A", firstInChat: false, displayText: "hi" };
    expect(s.voice.toggle.onUserPrompt(payload as never)).toBeUndefined();
    expect(s.prefs.get(VOICE_LANGUAGE_KEY)).toBe("vi");
    s.voice.setOn("A", true);
    await s.say("Hello default.");
    expect(s.engineOf("kitten-nano-en")?.made).toEqual(["Hello default."]);
  });

  it("after a rejected manifest read the next say reads again", async () => {
    let calls = 0;
    const readManifest = vi.fn(() => {
      calls += 1;
      if (calls === 1) return Promise.reject(new Error("stalled"));
      return Promise.resolve(manifest([EN]));
    });
    const s = setup({}, { readManifest });
    await flush();
    expect(readManifest).toHaveBeenCalledTimes(1);
    s.voice.setOn("A", true);
    await s.say("Second try.");
    expect(readManifest).toHaveBeenCalledTimes(2);
    expect(s.engineOf("kitten-nano-en")?.made).toEqual(["Second try."]);
  });
});
