import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createAgentVoice } from "./voice.js";
import { resetSpeechQueue } from "./voice-queue.js";
import { voiceLinks } from "./links.js";
import type { ToolContext } from "@cuatoi/web-agent-core";
import type { AgentVoiceOptions, SpeechSynthesisLike, SpeechUtteranceLike, SpeechVoiceLike } from "./types.js";

const VOICE_US: SpeechVoiceLike = { name: "English (US)", lang: "en-US", localService: true };

function setup(options: AgentVoiceOptions = {}) {
  const spoken: SpeechUtteranceLike[] = [];
  const synthesis: SpeechSynthesisLike = {
    getVoices: () => [VOICE_US],
    speak: (u) => { spoken.push(u); },
    cancel: vi.fn(),
    addEventListener: () => undefined,
    removeEventListener: () => undefined,
  };
  const setVolume = vi.fn();
  // One preferences map per chat, like the panel's SessionPreferences.
  const chats = new Map<string, Map<string, unknown>>();
  const storeOf = (id: string) => { let m = chats.get(id); if (!m) { m = new Map(); chats.set(id, m); } return m; };
  let chat = "A";
  const store = storeOf("A");
  const prefs = { get: (k: string) => storeOf(chat).get(k), set: (k: string, v: unknown) => void storeOf(chat).set(k, v) };
  const switchTo = (id: string) => { chat = id; voice.toggle.onSessionChange?.(id); };
  const voice = createAgentVoice({ kokoro: false, ...options }, {
    getSynthesis: () => synthesis,
    createUtterance: (text) => ({ text, voice: null, lang: "", rate: 1, pitch: 1, volume: 1, onend: null, onerror: null }),
    documentLang: () => "en-US",
    setTimeout: (fn, ms) => setTimeout(fn, ms),
    clearTimeout: (id) => clearTimeout(id),
    baseURI: () => "https://shop.test/",
    readManifest: () => ({ stt: [], tts: [], vadFile: null, runtimes: {} }),
    player: () => ({ play: () => Promise.resolve({ kind: "end" as const }), setVolume }),
  });
  voice.toggle.attachPreferences?.(prefs);
  voice.toggle.onSessionChange?.("A");
  void voice.toggle.pick(); // voice on
  const ctx = (): ToolContext => ({ app: {}, signal: new AbortController().signal, sessionId: "A" });
  const finishLast = async () => {
    await vi.advanceTimersByTimeAsync(0);
    spoken.at(-1)!.onend?.();
  };
  return { voice, spoken, setVolume, store, storeOf, switchTo, say: (text: string) => voice.sayTool.execute({ text }, ctx()), finishLast };
}

beforeEach(() => vi.useFakeTimers());
afterEach(() => { vi.useRealTimers(); vi.restoreAllMocks(); resetSpeechQueue(); });

describe("agentVoice volume", () => {
  it("R1 the speaker offers a range: label, icon, 0..100 by 5 and a percent text", () => {
    const s = setup();
    const r = s.voice.toggle.contextRange!();
    expect([r.label, r.icon, r.min, r.max, r.step, r.value]).toEqual(["Volume", "volume_up", 0, 100, 5, 100]);
    expect(r.format!(80)).toBe("80 %");
    expect(s.voice.toggle.contextChoices?.()).toEqual([]); // one language, no rows: the column alone opens the menu
  });

  it("R2 set applies at once; done saves; each chat keeps its own volume", () => {
    const s = setup();
    s.voice.toggle.contextRange!().set(50, false);
    expect(s.setVolume).toHaveBeenLastCalledWith(50);
    expect(s.store.get("voice.volume")).toBeUndefined();
    s.voice.toggle.contextRange!().set(50, true);
    expect(s.store.get("voice.volume")).toBe(50);

    s.switchTo("B");
    expect(s.setVolume).toHaveBeenLastCalledWith(100);
    expect(s.voice.toggle.contextRange!().value).toBe(100);
    s.switchTo("A");
    expect(s.voice.toggle.contextRange!().value).toBe(50);
    expect(s.setVolume).toHaveBeenLastCalledWith(50);
  });

  it("R3 a saved value that is not a step of 5 or out of range is repaired", () => {
    const s = setup();
    s.storeOf("B").set("voice.volume", 999);
    s.switchTo("B");
    expect(s.voice.toggle.contextRange!().value).toBe(100);
    s.storeOf("A").set("voice.volume", "loud");
    s.switchTo("A");
    expect(s.voice.toggle.contextRange!().value).toBe(100);
  });

  it("R4 the system voice speaks the next sentence at (volume/100)^2; the running sentence keeps its volume", async () => {
    const s = setup();
    s.voice.toggle.contextRange!().set(50, true);
    const first = s.say("One.");
    await s.finishLast();
    await expect(first).resolves.toEqual({ content: '{"spoken":true}' });
    expect(s.spoken[0].volume).toBe(0.25);
    s.voice.toggle.contextRange!().set(0, true);
    const second = s.say("Two.");
    await s.finishLast();
    await expect(second).resolves.toEqual({ content: '{"spoken":true}' });
    expect(s.spoken[1].volume).toBe(0);
    expect(s.spoken[0].volume).toBe(0.25); // the finished one was not changed
  });

  it("R5 Live keeps the volume range and drops the languages", () => {
    const s = setup();
    voiceLinks.get(s.voice)!.hold("A");
    expect(s.voice.toggle.contextChoices?.()).toEqual([]);
    expect(s.voice.toggle.contextRange!().value).toBe(100);
    s.voice.toggle.contextRange!().set(45, true);
    expect(s.voice.toggle.contextRange!().value).toBe(45);
  });
});
