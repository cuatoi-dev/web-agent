import { describe, expect, it, vi } from "vitest";
import type { SessionPreferences } from "@cuatoi/web-agent-core";
import { LANGUAGE_KEY } from "./speech-choice.js";
import { createDictationProvider } from "./provider.js";
import type { PageManifest, SpeechChoice } from "./speech.types.js";
import type { SttModel, SttRuntime } from "./runtime.types.js";
import type { DictationDeps, Recording, WhisperEngine } from "./types.js";

const SHA = "b".repeat(64);
const tiny = (id: string, languages: string[]): SttModel =>
  ({ id, runtime: "tinyasr", dir: id, languages, files: { model: { path: `${id}.tzf.gz`, sha256: SHA } } });
const MANIFEST: PageManifest = {
  stt: [{ id: "whisper-base.en", runtime: "transformers", dir: "whisper-base.en", languages: ["en"], files: {}, options: { dtype: "q8", multilingual: false } },
    tiny("tinyasr-vi", ["vi"]), tiny("tinyasr-zh", ["zh"])],
  tts: [],
  vadFile: "silero-vad/silero_vad_v5.onnx",
  runtimes: { tinyasr: { engine: "runtimes/tinyasr/tinyasr.wasm", sha256: SHA } },
};
const TINYASR: SttRuntime = { id: "tinyasr", createEngine: () => { throw new Error("not used: createEngine is a fake"); } };

async function flush(): Promise<void> {
  for (let i = 0; i < 10; i++) await Promise.resolve();
}

/** One chat's preferences per session id, like the panel's. */
function chats() {
  const store = new Map<string, Record<string, unknown>>();
  let active = "s1";
  const prefs: SessionPreferences = {
    get: (key) => store.get(active)?.[key],
    set: (key, value) => { store.set(active, { ...store.get(active), [key]: value }); },
  };
  return { prefs, store, open: (id: string) => { active = id; } };
}

function setup(o: { manifest?: PageManifest | null; runtimes?: SttRuntime[]; text?: string; documentLang?: string; languages?: string[]; slowText?: boolean } = {}) {
  const choices: SpeechChoice[] = [];
  let finish: (text: string) => void = () => undefined;
  const transcribe = vi.fn(() => o.slowText ? new Promise<string>((r) => { finish = r; }) : Promise.resolve(o.text ?? "xin chào"));
  const createEngine = vi.fn((c: SpeechChoice): WhisperEngine => {
    choices.push(c);
    return { ensureLoaded: () => Promise.resolve(), isLoading: () => false, isStarting: () => false, percent: () => 100, onProgress: () => () => undefined, transcribe, dispose: vi.fn() };
  });
  const discard = vi.fn();
  const recording: Recording = { stop: () => Promise.resolve(new Float32Array(16000).fill(0.2)), discard };
  const deps: DictationDeps = {
    isSecureContext: () => true, hasGetUserMedia: () => true, hasWasm: () => true,
    getUserMedia: () => Promise.resolve({} as MediaStream),
    startRecording: () => recording,
    createEngine,
    readManifest: vi.fn(() => Promise.resolve(o.manifest === undefined ? MANIFEST : o.manifest)),
    documentLang: () => o.documentLang ?? "en-US",
    now: () => Date.now(),
    document,
  };
  const provider = createDictationProvider({ runtimes: o.runtimes ?? [TINYASR], words: ["pounds"], languages: o.languages }, deps);
  const c = chats();
  provider.attachPreferences?.(c.prefs);
  const insertText = vi.fn();
  provider.attachComposer?.({ insertText, getText: () => "", appendText: vi.fn(), replaceEnd: vi.fn(() => true), submit: vi.fn() });
  provider.onSessionChange?.("s1");
  const slot = provider.slot?.() as HTMLElement;
  const dictate = async () => { await provider.pick(); await provider.pick(); await flush(); };
  return { provider, deps, choices, c, insertText, dictate, slot, transcribe, discard, finish: (t: string) => finish(t) };
}

describe("dictation languages", () => {
  it("shows the badge and a menu with the names in their own language", async () => {
    const s = setup();
    await flush();
    expect(s.provider.view?.()).toMatchObject({ badge: "EN", badgeLabel: "English" });
    expect(s.provider.contextChoices?.()).toEqual([
      { id: "en", label: "English", badge: "EN", checked: true },
      { id: "vi", label: "Tiếng Việt", badge: "VI", checked: false },
      { id: "zh", label: "中文", badge: "CN", checked: false },
    ]);
    expect(s.deps.readManifest).toHaveBeenCalledTimes(1);
  });
  it("saves the choice in this chat, and the next recording uses its model", async () => {
    const s = setup();
    await flush();
    s.provider.pickContext?.("vi");
    expect(s.c.store.get("s1")).toEqual({ "speech.language": "vi" });
    expect(s.provider.view?.()).toMatchObject({ badge: "VI", badgeLabel: "Tiếng Việt" });
    await s.dictate();
    expect(s.choices.at(-1)).toMatchObject({ language: "vi", model: { id: "tinyasr-vi" } });
    expect(s.choices.at(-1)?.ctx).toMatchObject({ language: "vi", words: ["pounds"], runtimeSha256: SHA });
    expect(s.choices.at(-1)?.ctx?.runtimeUrl).toMatch(/\/web-agent-whisper\/runtimes\/tinyasr\/tinyasr\.wasm$/);
    expect(s.choices.at(-1)?.ctx?.vadUrl).toMatch(/\/web-agent-whisper\/models\/silero-vad\/silero_vad_v5\.onnx$/);
    expect(s.insertText).toHaveBeenCalledWith("xin chào");
  });
  it("another chat has its own language", async () => {
    const s = setup();
    await flush();
    s.provider.pickContext?.("zh");
    s.c.open("s2");
    s.provider.onSessionChange?.("s2");
    expect(s.provider.view?.()).toMatchObject({ badge: "EN" });
    s.c.open("s1");
    s.provider.onSessionChange?.("s1");
    expect(s.provider.view?.()).toMatchObject({ badge: "CN" });
  });
  it("offers no menu while it records, and none while Live is on", async () => {
    const s = setup();
    await flush();
    await s.provider.pick();
    expect(s.provider.contextChoices?.()).toEqual([]);
    await s.provider.pick();
    await flush();
    const link = (await import("./links.js")).dictationLinks.get(s.provider)!;
    link.setBlocked(true);
    expect(s.provider.contextChoices?.()).toEqual([]);
    s.provider.pickContext?.("vi");
    expect(s.c.store.get("s1")).toBeUndefined();
  });
  it("without the runtime, its languages are not offered and the console says what to do", async () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => undefined);
    const s = setup({ runtimes: [] });
    await flush();
    expect(s.provider.contextChoices?.()).toEqual([]); // only "en" is left: no menu
    expect(s.provider.view?.().badge).toBeUndefined();
    expect(warn).toHaveBeenCalledTimes(1);
    expect(String(warn.mock.calls[0][0])).toContain("tinyasrRuntime");
    warn.mockRestore();
  });
  it("with no models.json: no badge, no menu, no message, and today's Whisper engine", async () => {
    const s = setup({ manifest: null });
    await flush();
    expect(s.provider.view?.().badge).toBeUndefined();
    expect(s.provider.contextChoices?.()).toEqual([]);
    await s.dictate();
    expect(s.choices[0]).toMatchObject({ model: null, runtime: null, ctx: null });
  });
  it("an empty text for 1 s of speech shows today's 'nothing heard' state", async () => {
    const s = setup({ text: "" });
    await flush();
    s.provider.pickContext?.("vi");
    await s.dictate();
    expect(s.transcribe).toHaveBeenCalledTimes(1);
    expect(s.insertText).not.toHaveBeenCalled();
    expect(s.slot.textContent).toContain("No speech heard.");
  });

  it("the host's `languages` set the rows of the menu and their order", async () => {
    const s = setup({ languages: ["zh", "vi"] });
    await flush();
    expect(s.provider.contextChoices?.()?.map((x) => x.id)).toEqual(["zh", "vi"]);
    expect(s.provider.view?.()).toMatchObject({ badge: "CN" }); // the document language is not in the list: the first one
  });
  it("a language code that no model has gives one warning that names it; the others stay", async () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => undefined);
    const s = setup({ languages: ["vi", "xx", "en"] });
    await flush();
    expect(s.provider.contextChoices?.()?.map((x) => x.id)).toEqual(["vi", "en"]);
    expect(warn).toHaveBeenCalledTimes(1);
    expect(String(warn.mock.calls[0][0])).toContain("\"xx\"");
    warn.mockRestore();
  });
  it("when no code matches, every language is offered", async () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => undefined);
    const s = setup({ languages: ["xx"] });
    await flush();
    expect(s.provider.contextChoices?.()?.map((x) => x.id)).toEqual(["en", "vi", "zh"]);
    warn.mockRestore();
  });
  it("a language that needs a missing runtime is explained by the runtime line only", async () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => undefined);
    const s = setup({ runtimes: [], languages: ["en", "vi", "zh"] });
    await flush();
    expect(s.provider.contextChoices?.()).toEqual([]);
    expect(warn).toHaveBeenCalledTimes(1);
    expect(String(warn.mock.calls[0][0])).toContain("tinyasrRuntime");
    warn.mockRestore();
  });
  it("with one language left there is no menu and no badge", async () => {
    const s = setup({ languages: ["vi"] });
    await flush();
    expect(s.provider.contextChoices?.()).toEqual([]);
    expect(s.provider.view?.().badge).toBeUndefined();
  });
});

describe("a recording belongs to the chat in which it was spoken", () => {
  it("a chat change while it records discards the recording and writes nothing", async () => {
    const s = setup();
    await flush();
    await s.provider.pick(); // listening
    s.c.open("s2");
    s.provider.onSessionChange?.("s2");
    expect(s.discard).toHaveBeenCalledTimes(1);
    await s.provider.pick(); // a press in the new chat starts a new recording; nothing of the old one is transcribed
    expect(s.transcribe).not.toHaveBeenCalled();
    expect(s.insertText).not.toHaveBeenCalled();
  });
  it("a chat change while it transcribes drops the text: not written, not in the new language", async () => {
    const s = setup({ slowText: true });
    await flush();
    s.provider.pickContext?.("vi");
    await s.provider.pick();
    const stopped = s.provider.pick(); // stop: now transcribing in the language of chat s1
    await flush();
    expect(s.choices.at(-1)).toMatchObject({ language: "vi" });
    s.c.open("s2");
    s.provider.onSessionChange?.("s2");
    s.finish("xin chào");
    await stopped;
    await flush();
    expect(s.insertText).not.toHaveBeenCalled();
    expect(s.provider.view?.()).toMatchObject({ badge: "EN" });
    expect(s.provider.view?.().disabled).toBeFalsy(); // the button is free again in the new chat
  });
  it("a recording started before the first session id switches to the chat's saved language", async () => {
    const c = chats();
    c.store.set("s-vi", { [LANGUAGE_KEY]: "vi" });
    const choices: SpeechChoice[] = [];
    const transcribe = vi.fn(() => Promise.resolve("xin chào"));
    const createEngine = vi.fn((ch: SpeechChoice): WhisperEngine => {
      choices.push(ch);
      return {
        ensureLoaded: () => Promise.resolve(), isLoading: () => false, isStarting: () => false,
        percent: () => 100, onProgress: () => () => undefined, transcribe, dispose: vi.fn(),
      };
    });
    const discard = vi.fn();
    const recording: Recording = { stop: () => Promise.resolve(new Float32Array(16000).fill(0.2)), discard };
    const provider = createDictationProvider({ runtimes: [TINYASR], words: ["pounds"] }, {
      isSecureContext: () => true, hasGetUserMedia: () => true, hasWasm: () => true,
      getUserMedia: () => Promise.resolve({} as MediaStream),
      startRecording: () => recording,
      createEngine,
      readManifest: vi.fn(() => Promise.resolve(MANIFEST)),
      documentLang: () => "en-US",
      now: () => Date.now(),
      document,
    });
    const insertText = vi.fn();
    provider.attachComposer?.({ insertText, getText: () => "", appendText: vi.fn(), replaceEnd: vi.fn(() => true), submit: vi.fn() });
    await flush();
    await provider.pick(); // starts recording with default language ("en") before first session id
    expect(choices.at(-1)).toMatchObject({ language: "en" });
    // Now the first session arrives with saved language "vi"
    c.open("s-vi");
    provider.attachPreferences?.(c.prefs);
    provider.onSessionChange?.("s-vi");
    await flush();
    expect(discard).not.toHaveBeenCalled();
    expect(choices.at(-1)).toMatchObject({ language: "vi" });
    await provider.pick(); // stop and transcribe in "vi"
    await flush();
    expect(insertText).toHaveBeenCalledWith("xin chào");
  });
});
