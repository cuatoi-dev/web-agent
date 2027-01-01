import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { buildTools } from "@cuatoi/web-agent-core";
import type { ToolContext } from "@cuatoi/web-agent-core";
import { createAgentVoice } from "./voice.js";
import { voiceLinks } from "./links.js";
import { resetSpeechQueue } from "./voice-queue.js";
import type {
  AgentVoiceOptions,
  SpeechSynthesisLike,
  SpeechUtteranceLike,
  SpeechVoiceLike,
} from "./types.js";

const VOICE_US: SpeechVoiceLike = { name: "English (US)", lang: "en-US", localService: true };
const OK = { content: '{"spoken":true}' };
const OFF = { content: "The user turned the agent voice off. Reply in text.", isError: true };
const STOPPED = { content: "Stopped.", isError: true };
const UNAVAILABLE = { content: "Speech is not available on this computer.", isError: true };

function setup(
  options: AgentVoiceOptions = {},
  over: { voices?: SpeechVoiceLike[]; documentLang?: string; noEngine?: boolean } = {},
) {
  let voices: SpeechVoiceLike[] = over.voices ?? [VOICE_US];
  const listeners = new Set<() => void>();
  const spoken: SpeechUtteranceLike[] = [];
  const speak = vi.fn((u: SpeechUtteranceLike) => { spoken.push(u); });
  const cancel = vi.fn();
  const synthesis: SpeechSynthesisLike = {
    getVoices: () => voices,
    speak,
    cancel,
    addEventListener: (_type, l) => { listeners.add(l); },
    removeEventListener: (_type, l) => { listeners.delete(l); },
  };
  const voice = createAgentVoice({ kokoro: false, ...options }, {
    getSynthesis: () => (over.noEngine ? null : synthesis),
    createUtterance: (text) => ({ text, voice: null, lang: "", rate: 1, pitch: 1, onend: null, onerror: null }),
    documentLang: () => over.documentLang ?? "en-US",
    setTimeout: (fn, ms) => setTimeout(fn, ms),
    clearTimeout: (id) => clearTimeout(id),
    baseURI: () => "http://localhost/",
    kokoro: () => {
      throw new Error("kokoro is not configured in this test");
    },
    player: () => {
      throw new Error("the player is not used by the system voice");
    },
  });
  const ctx = (sessionId?: string, signal = new AbortController().signal): ToolContext =>
    ({ app: {}, signal, sessionId });
  const say = (text: string, sessionId?: string, signal?: AbortSignal) =>
    voice.sayTool.execute({ text }, ctx(sessionId, signal));
  const fireVoicesChanged = (): void => { for (const l of [...listeners]) l(); };
  const setVoices = (next: SpeechVoiceLike[]): void => { voices = next; };
  const turnOn = (sessionId = "s1"): void => {
    voice.toggle.onSessionChange?.(sessionId);
    void voice.toggle.pick();
  };
  return { voice, synthesis, speak, cancel, spoken, say, ctx, fireVoicesChanged, setVoices, turnOn };
}

const flush = async (): Promise<void> => {
  await vi.advanceTimersByTimeAsync(0);
  for (let i = 0; i < 5; i++) await Promise.resolve();
};

/** Say "Again." and end it: proves the queue is free after an error. */
async function expectNextSayWorks(s: ReturnType<typeof setup>): Promise<void> {
  const p = s.say("Again.", "s1");
  await flush();
  s.spoken.at(-1)!.onend?.();
  await expect(p).resolves.toEqual(OK);
}

beforeEach(() => { vi.useFakeTimers(); });
afterEach(() => { vi.useRealTimers(); vi.restoreAllMocks(); resetSpeechQueue(); });

describe("agentVoice button", () => {
  it("V1 no engine: disabled with the unavailable text, pick does nothing", () => {
    const s = setup({}, { noEngine: true });
    const view = { icon: "volume_off", label: "Agent voice is not available on this computer", disabled: true, tooltip: "Agent voice is not available on this computer" };
    expect(s.voice.toggle.view?.()).toEqual(view);
    void s.voice.toggle.pick();
    expect(s.voice.toggle.view?.()).toEqual(view);
  });

  it("V2 off, on, off", () => {
    const s = setup();
    s.voice.toggle.onSessionChange?.("s1");
    const off = { icon: "volume_off", label: "Turn on agent voice", tooltip: "Turn on agent voice" };
    expect(s.voice.toggle.view?.()).toEqual(off);
    void s.voice.toggle.pick();
    expect(s.voice.toggle.view?.()).toEqual({ icon: "volume_up", label: "Turn off agent voice", tooltip: "Turn off agent voice" });
    void s.voice.toggle.pick();
    expect(s.voice.toggle.view?.()).toEqual(off);
    expect(s.voice.toggle.hasPending()).toBe(false);
    expect(s.voice.toggle.onUserPrompt({} as never)).toBeUndefined();
  });

  it("V3 custom labels override all three", () => {
    const labels = { on: "Mute", off: "Speak", unavailable: "No voice" };
    const none = setup({ labels }, { noEngine: true });
    expect(none.voice.toggle.view?.()).toMatchObject({ label: "No voice", tooltip: "No voice" });
    const s = setup({ labels });
    s.voice.toggle.onSessionChange?.("s1");
    expect(s.voice.toggle.view?.()).toMatchObject({ label: "Speak", tooltip: "Speak" });
    void s.voice.toggle.pick();
    expect(s.voice.toggle.view?.()).toMatchObject({ label: "Mute", tooltip: "Mute" });
  });

  it("V22 voiceschanged activates the button; a network voice is never chosen", async () => {
    const net: SpeechVoiceLike = { name: "Google US", lang: "en-US", localService: false };
    const s = setup({}, { voices: [net] });
    expect(s.voice.toggle.view?.()).toMatchObject({ disabled: true });
    s.turnOn("s1");
    expect(s.voice.toggle.view?.()).toMatchObject({ disabled: true });
    s.setVoices([net]);
    s.fireVoicesChanged();
    expect(s.voice.toggle.view?.()).toMatchObject({ disabled: true });
    s.setVoices([net, VOICE_US]);
    s.fireVoicesChanged();
    expect(s.voice.toggle.view?.()).toEqual({ icon: "volume_off", label: "Turn on agent voice", tooltip: "Turn on agent voice" });
    const only = setup({ defaultOn: true }, { voices: [net] });
    const p = only.say("Hi.", "s1");
    await vi.advanceTimersByTimeAsync(0);
    expect(only.speak).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(5000);
    await expect(p).resolves.toEqual(UNAVAILABLE);
  });

  it("V23 state is per chat; defaultOn applies to a new chat; say uses ctx.sessionId, else the current chat", async () => {
    const s = setup();
    const listener = vi.fn();
    s.voice.toggle.subscribe?.(listener);
    s.voice.toggle.onSessionChange?.("A");
    expect(listener).toHaveBeenCalled();
    void s.voice.toggle.pick();
    expect(s.voice.toggle.view?.()).toMatchObject({ icon: "volume_up" });
    s.voice.toggle.onSessionChange?.("B");
    expect(s.voice.toggle.view?.()).toMatchObject({ icon: "volume_off" });
    s.voice.toggle.onSessionChange?.("A");
    expect(s.voice.toggle.view?.()).toMatchObject({ icon: "volume_up" });
    await expect(s.say("Hi.", "B")).resolves.toEqual(OFF);
    const p = s.say("Hi.");
    await flush();
    expect(s.spoken).toHaveLength(1);
    s.spoken[0].onend?.();
    await expect(p).resolves.toEqual(OK);

    const d = setup({ defaultOn: true });
    d.voice.toggle.onSessionChange?.("A");
    expect(d.voice.toggle.view?.()).toMatchObject({ icon: "volume_up" });
    d.voice.toggle.onSessionChange?.("B");
    expect(d.voice.toggle.view?.()).toMatchObject({ icon: "volume_up" });
    void d.voice.toggle.pick();
    expect(d.voice.toggle.view?.()).toMatchObject({ icon: "volume_off" });
    d.voice.toggle.onSessionChange?.("A");
    expect(d.voice.toggle.view?.()).toMatchObject({ icon: "volume_up" });
  });
});

describe("agentVoice voice choice", () => {
  const voices: SpeechVoiceLike[] = [
    { name: "Deutsch", lang: "de-DE", localService: true },
    { name: "English (US)", lang: "en_US", localService: true },
    { name: "English (UK)", lang: "en-GB", localService: true },
  ];
  async function chosen(options: AgentVoiceOptions, documentLang?: string): Promise<SpeechUtteranceLike> {
    resetSpeechQueue(); // an earlier call in the same test still holds the page-wide queue
    const s = setup(options, { voices, documentLang });
    s.turnOn("s1");
    void s.say("Hi.", "s1");
    await flush();
    return s.spoken[0];
  }

  it("V4 language match with normalization and fallbacks", async () => {
    const exact = await chosen({ lang: "en-US" });
    expect(exact.voice?.name).toBe("English (US)");
    expect(exact.lang).toBe("en_US");
    expect((await chosen({ lang: "en-AU" })).voice?.name).toBe("English (US)");
    expect((await chosen({}, "de-AT")).voice?.name).toBe("Deutsch");
    expect((await chosen({}, "")).voice?.name).toBe("English (US)");
  });

  it("V5 an exact voice name wins", async () => {
    expect((await chosen({ voice: "English (UK)", lang: "en-US" })).voice?.name).toBe("English (UK)");
  });

  it("V6 an unknown voice name warns once, then falls back", async () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    const s = setup({ voice: "Missing", lang: "en-US" }, { voices });
    expect(warn).toHaveBeenCalledTimes(1);
    expect(warn.mock.calls[0][0]).toContain("Missing");
    s.fireVoicesChanged();
    expect(warn).toHaveBeenCalledTimes(1);
    s.turnOn("s1");
    void s.say("Hi.", "s1");
    await flush();
    expect(s.spoken[0].voice?.name).toBe("English (US)");

    warn.mockClear();
    const late = setup({ voice: "Missing" }, { voices: [] });
    expect(warn).not.toHaveBeenCalled();
    late.setVoices([VOICE_US]);
    late.fireVoicesChanged();
    expect(warn).toHaveBeenCalledTimes(1);
  });
});

describe("agentVoice say tool", () => {
  it("V7 resolves only after end, with the chosen voice", async () => {
    const s = setup();
    s.turnOn("s1");
    let settled = false;
    const p = s.say("Looking up your orders now.", "s1").then((r) => { settled = true; return r; });
    await flush();
    expect(settled).toBe(false);
    expect(s.spoken).toHaveLength(1);
    expect(s.spoken[0].text).toBe("Looking up your orders now.");
    expect(s.spoken[0].voice?.name).toBe("English (US)");
    expect(s.speak).toHaveBeenCalledTimes(1);
    s.spoken[0].onend?.();
    await expect(p).resolves.toEqual(OK);
    expect(s.cancel).not.toHaveBeenCalled();
  });

  it("V8 length limit", async () => {
    const s = setup();
    s.turnOn("s1");
    const err = { content: "Text must be 1-500 characters.", isError: true };
    await expect(s.say("", "s1")).resolves.toEqual(err);
    await expect(s.say("   ", "s1")).resolves.toEqual(err);
    await expect(s.say("a".repeat(501), "s1")).resolves.toEqual(err);
    expect(s.speak).not.toHaveBeenCalled();
    const small = setup({ maxChars: 10 });
    small.turnOn("s1");
    await expect(small.say("a".repeat(11), "s1")).resolves.toEqual({ content: "Text must be 1-10 characters.", isError: true });
  });

  it("V9 voice off returns the error and starts nothing", async () => {
    const s = setup();
    s.voice.toggle.onSessionChange?.("s1");
    await expect(s.say("Hi.", "s1")).resolves.toEqual(OFF);
    expect(s.speak).not.toHaveBeenCalled();
  });

  it("V10 a 500-character sentence at rate 1 is not cut off at 15 s", async () => {
    const s = setup();
    s.turnOn("s1");
    let settled = false;
    const p = s.say("a".repeat(500), "s1").then((r) => { settled = true; return r; });
    await flush();
    expect(s.spoken).toHaveLength(1);
    await vi.advanceTimersByTimeAsync(40000);
    expect(settled).toBe(false);
    s.spoken[0].onend?.();
    await expect(p).resolves.toEqual(OK);
  });

  it("V11 turning the voice off while speaking cancels at once", async () => {
    const onError = vi.fn();
    const s = setup({ onError });
    s.turnOn("s1");
    const p = s.say("Long text.", "s1");
    await flush();
    void s.voice.toggle.pick();
    expect(s.cancel).toHaveBeenCalledTimes(1);
    expect(s.spoken[0].onerror).toBeNull();
    s.spoken[0].onerror?.({ error: "interrupted" });
    await expect(p).resolves.toEqual(OFF);
    expect(onError).not.toHaveBeenCalled();
    void s.voice.toggle.pick();
    await expectNextSayWorks(s);
  });

  it("V12 abort while speaking cancels and settles", async () => {
    const onError = vi.fn();
    const s = setup({ onError });
    s.turnOn("s1");
    const ctl = new AbortController();
    const p = s.say("Long text.", "s1", ctl.signal);
    await flush();
    ctl.abort();
    expect(s.cancel).toHaveBeenCalledTimes(1);
    await expect(p).resolves.toEqual(STOPPED);
    expect(onError).not.toHaveBeenCalled();
    s.spoken[0].onerror?.({ error: "interrupted" });
    await expectNextSayWorks(s);
  });

  it("V13 abort before speaking", async () => {
    const s = setup();
    s.turnOn("s1");
    const ctl = new AbortController();
    ctl.abort();
    await expect(s.say("Hi.", "s1", ctl.signal)).resolves.toEqual(STOPPED);
    expect(s.speak).not.toHaveBeenCalled();
  });

  it("V14 two calls speak one after the other", async () => {
    const s = setup();
    s.turnOn("s1");
    const a = s.say("First.", "s1");
    const b = s.say("Second.", "s1");
    await flush();
    expect(s.spoken.map((u) => u.text)).toEqual(["First."]);
    s.spoken[0].onend?.();
    await expect(a).resolves.toEqual(OK);
    await flush();
    expect(s.spoken.map((u) => u.text)).toEqual(["First.", "Second."]);
    s.spoken[1].onend?.();
    await expect(b).resolves.toEqual(OK);
  });

  it("V15 a waiting call never cancels; it speaks after the first is aborted", async () => {
    const s = setup();
    s.turnOn("s1");
    const ctl = new AbortController();
    const a = s.say("First.", "s1", ctl.signal);
    const b = s.say("Second.", "s1");
    await flush();
    ctl.abort();
    await expect(a).resolves.toEqual(STOPPED);
    await flush();
    expect(s.spoken).toHaveLength(2);
    expect(s.spoken[1].text).toBe("Second.");
    expect(s.cancel).toHaveBeenCalledTimes(1);
    s.spoken[1].onend?.();
    await expect(b).resolves.toEqual(OK);
  });

  it("V17 a sentence with no end times out and frees the queue", async () => {
    const onError = vi.fn();
    const s = setup({ sentenceTimeoutMs: 1000, onError });
    s.turnOn("s1");
    let settled = false;
    const p = s.say("a".repeat(20), "s1").then((r) => { settled = true; return r; });
    await flush();
    await vi.advanceTimersByTimeAsync(3999);
    expect(settled).toBe(false);
    await vi.advanceTimersByTimeAsync(1);
    await expect(p).resolves.toEqual({ content: "Speech timed out.", isError: true });
    expect(s.cancel).toHaveBeenCalledTimes(1);
    expect(onError).toHaveBeenCalledWith({ code: "timeout", message: "Speech timed out." });
    await expectNextSayWorks(s);
  });

  it("V18 an error event fails the call and frees the queue", async () => {
    const onError = vi.fn();
    const s = setup({ onError });
    s.turnOn("s1");
    const p = s.say("Hi.", "s1");
    await flush();
    s.spoken[0].onerror?.({ error: "synthesis-failed" });
    await expect(p).resolves.toEqual({ content: "Speech failed: synthesis-failed.", isError: true });
    expect(s.cancel).toHaveBeenCalledTimes(1);
    expect(onError).toHaveBeenCalledWith({ code: "speech-failed", message: "Speech failed: synthesis-failed." });
    await expectNextSayWorks(s);
  });

  it("V19 rate and pitch reach the utterance", async () => {
    const s = setup({ rate: 1.5, pitch: 0.5 });
    s.turnOn("s1");
    void s.say("Hi.", "s1");
    await flush();
    expect(s.spoken[0].rate).toBe(1.5);
    expect(s.spoken[0].pitch).toBe(0.5);
  });

  it("V20 waits for voiceschanged, then speaks", async () => {
    const s = setup({ defaultOn: true }, { voices: [] });
    let settled = false;
    const p = s.say("Hi.", "s1").then((r) => { settled = true; return r; });
    await flush();
    expect(s.speak).not.toHaveBeenCalled();
    expect(settled).toBe(false);
    s.setVoices([VOICE_US]);
    s.fireVoicesChanged();
    await flush();
    expect(s.spoken).toHaveLength(1);
    s.spoken[0].onend?.();
    await expect(p).resolves.toEqual(OK);
  });

  it("V21 gives up after 5 s with no voice list; an abort ends the wait early", async () => {
    const s = setup({ defaultOn: true }, { voices: [] });
    let settled = false;
    const p = s.say("Hi.", "s1").then((r) => { settled = true; return r; });
    await flush();
    await vi.advanceTimersByTimeAsync(4999);
    expect(settled).toBe(false);
    await vi.advanceTimersByTimeAsync(1);
    await expect(p).resolves.toEqual(UNAVAILABLE);
    expect(s.speak).not.toHaveBeenCalled();

    const ctl = new AbortController();
    const p2 = s.say("Hi.", "s1", ctl.signal);
    await flush();
    ctl.abort();
    await expect(p2).resolves.toEqual(UNAVAILABLE);
  });

  it("V25 splits sentences, and falls back to one utterance without Intl.Segmenter", async () => {
    const s = setup();
    s.turnOn("s1");
    const p = s.say("One. Two.", "s1");
    await flush();
    expect(s.spoken).toHaveLength(1);
    expect(s.spoken[0].text.trim()).toBe("One.");
    s.spoken[0].onend?.();
    await flush();
    expect(s.spoken).toHaveLength(2);
    expect(s.spoken[1].text.trim()).toBe("Two.");
    s.spoken[1].onend?.();
    await expect(p).resolves.toEqual(OK);

    const saved = Intl.Segmenter;
    delete (Intl as { Segmenter?: unknown }).Segmenter;
    try {
      const f = setup();
      f.turnOn("s1");
      void f.say("One. Two.", "s1");
      await flush();
      expect(f.spoken).toHaveLength(1);
      expect(f.spoken[0].text).toBe("One. Two.");
    } finally {
      (Intl as { Segmenter?: unknown }).Segmenter = saved;
    }
  });
});

describe("agentVoice dispose", () => {
  it("closing the session stops the sentence that is speaking and settles say as Stopped.", async () => {
    const onError = vi.fn();
    const s = setup({ onError });
    s.turnOn("s1");
    const p = s.say("Long text.", "s1");
    await flush();
    s.voice.toggle.dispose?.();
    expect(s.cancel).toHaveBeenCalledTimes(1);
    await expect(p).resolves.toEqual(STOPPED);
    expect(onError).not.toHaveBeenCalled();
  });

  it("dispose with nothing speaking is a no-op, and the provider keeps its state and listeners", async () => {
    const s = setup();
    const listener = vi.fn();
    s.voice.toggle.subscribe?.(listener);
    s.turnOn("s1");
    listener.mockClear();
    s.voice.toggle.dispose?.();
    expect(s.cancel).not.toHaveBeenCalled();
    expect(s.voice.toggle.view?.()).toMatchObject({ icon: "volume_up" });
    s.voice.toggle.onSessionChange?.("s1");
    expect(listener).toHaveBeenCalled();
    await expectNextSayWorks(s);
  });
});

describe("agentVoice say tool metadata", () => {
  it("V24 schema reaches the model, and the wording", () => {
    const s = setup();
    const { tools } = buildTools({ app: {} } as ToolContext, [s.voice.sayTool]);
    const desc = "Use say for short spoken updates to the user. It does not replace your written reply.";
    expect(tools).toEqual([{
      name: "say",
      description: desc,
      input_schema: { type: "object", properties: { text: { type: "string" } }, required: ["text"], additionalProperties: false },
    }]);
    const tool = s.voice.sayTool;
    expect(tool.promptSnippet).toBe(tools[0].description);
    expect(tool.icon).toBe("volume_up");
    const schema = tool.inputSchema as { safeParse(d: unknown): { success: boolean } };
    expect(schema.safeParse({ text: "hi" }).success).toBe(true);
    expect(schema.safeParse({ text: "hi", extra: 1 }).success).toBe(false);
    expect(schema.safeParse({}).success).toBe(false);
    expect(tool.inProgressPhrase?.("Whiskers", { input: { text: "Hello" }, status: "running" } as never)).toBe('Whiskers is saying "Hello"');
    expect(tool.inProgressPhrase?.("Whiskers")).toBe("Whiskers is speaking…");
    expect(tool.phrase?.({ input: { text: "Hello" }, outcomeSummary: '{"spoken":true}', failed: false }, "Whiskers")).toBe('Whiskers said: "Hello"');
    expect(tool.phrase?.({ input: { text: "Hello" }, outcomeSummary: "Speech timed out.", failed: true }, "Whiskers")).toBe("Whiskers could not speak: Speech timed out.");
    expect(tool.phraseWraps?.({ input: { text: "Hello" }, outcomeSummary: "", failed: false })).toBe(true);
    expect(tool.phraseWraps?.({ input: { text: "Hello" }, outcomeSummary: "x", failed: false })).toBe(true);
  });

  it("the failed line for a voice that is off does not show the instruction for the model", async () => {
    const s = setup();
    s.voice.toggle.onSessionChange?.("s1");
    const result = await s.say("Hi.", "s1");
    expect(result).toEqual(OFF);
    const line = s.voice.sayTool.phrase?.(
      { input: { text: "Hi." }, outcomeSummary: result.content, failed: true },
      "Whiskers",
    );
    expect(line).toBe("Whiskers could not speak: the agent voice is off.");
    expect(line).not.toContain("Reply in text");
  });
});

describe("agentVoice isOn and setOn", () => {
  it("isOn returns defaultOn and setOn updates the toggle view", () => {
    const s = setup({ defaultOn: false });
    expect(s.voice.isOn("s1")).toBe(false);
    s.voice.setOn("s1", true);
    expect(s.voice.isOn("s1")).toBe(true);
    s.voice.toggle.onSessionChange?.("s1");
    expect(s.voice.toggle.view?.()).toMatchObject({ icon: "volume_up" });
  });

  it("setOn(false) stops a speaking say call", async () => {
    const s = setup();
    s.voice.setOn("s1", true);
    const p = s.say("Hello there.", "s1");
    await flush();
    s.voice.setOn("s1", false);
    expect(s.cancel).toHaveBeenCalledTimes(1);
    await expect(p).resolves.toEqual(OFF);
  });

  it("setOn stores state with no usable voice while the button stays disabled", () => {
    const s = setup({}, { noEngine: true });
    s.voice.setOn("s1", true);
    expect(s.voice.isOn("s1")).toBe(true);
    expect(s.voice.toggle.view?.()).toMatchObject({ disabled: true });
  });

  it("voiceLinks.picks counts only toggle.pick() calls", () => {
    const s = setup();
    const link = voiceLinks.get(s.voice)!;
    s.voice.toggle.onSessionChange?.("s1");
    expect(link.picks("s1")).toBe(0);
    s.voice.setOn("s1", true);
    expect(link.picks("s1")).toBe(0);
    void s.voice.toggle.pick();
    expect(link.picks("s1")).toBe(1);
    void s.voice.toggle.pick();
    expect(link.picks("s1")).toBe(2);
  });
});
