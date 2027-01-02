import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createAgentVoice } from "./voice.js";
import { voiceLinks } from "./links.js";
import { resetSpeechQueue } from "./voice-queue.js";
import { createPageKokoro, PIECE_LIMIT_MS } from "./kokoro-engine.js";
import { LOAD_STALL_MS } from "./load-watchdog.js";
import { createKokoroRuntime } from "./kokoro-voice.js";
import { createAudioPlayer, RESUME_LIMIT_MS } from "./audio-player.js";
import { FakeAudioContext, flush, workerFactory } from "./kokoro-fakes.test-helpers.js";
import type { ToolContext } from "@cuatoi/web-agent-core";
import type { AgentVoiceOptions, SpeechSynthesisLike, SpeechUtteranceLike, SpeechVoiceLike } from "./types.js";

const VOICE_US: SpeechVoiceLike = { name: "English (US)", lang: "en-US", localService: true };
const OK = { content: '{"spoken":true}' };
const OFF = { content: "The user turned the agent voice off. Reply in text.", isError: true };
const STOPPED = { content: "Stopped.", isError: true };
const UNAVAILABLE = { content: "Speech is not available on this computer.", isError: true };
const BLOCKED = { content: "Speech failed: audio is blocked.", isError: true };
const TIMEOUT = { content: "Speech timed out.", isError: true };

/** One page: one worker factory, one engine map, one audio context. Two voices may share it. */
function page() {
  const f = workerFactory();
  const engines = createPageKokoro({ createWorker: f.createWorker, setTimeout: (fn, ms) => setTimeout(fn, ms), clearTimeout: (id) => clearTimeout(id) });
  const kokoro = vi.fn((m: string, w: string) => engines(m, w));
  const ctx = new FakeAudioContext();
  const player = createAudioPlayer({ createContext: () => ctx, setTimeout: (fn, ms) => setTimeout(fn, ms), clearTimeout: (id) => clearTimeout(id) });
  const answered = new Set<number>();
  const worker = () => f.workers[f.workers.length - 1];
  /** Answers every piece asked so far. */
  const answerAll = () => { for (const m of worker().speaks()) if (!answered.has(m.id)) { answered.add(m.id); worker().answer(m.id); } };
  /** Ends every sound that is playing. */
  const endAll = () => { for (const s of ctx.sources) if (s.started && !s.stopped && s.onended) s.end(); };
  /** Answers and ends until nothing is left, like a fast worker and short sounds. */
  const drive = async () => { for (let i = 0; i < 20; i++) { await flush(); answerAll(); await flush(); endAll(); } };
  return { f, kokoro, ctx, player, worker, answerAll, endAll, drive };
}

const KOKORO_MODEL = { id: "kokoro-v1.0", runtime: "kokoro", dir: "kokoro-v1.0", languages: ["en"], files: {} };

function setup(options: AgentVoiceOptions = { kokoro: true }, p = page(), over: { voices?: SpeechVoiceLike[] } = {}) {
  const voices = over.voices ?? [VOICE_US];
  const spoken: SpeechUtteranceLike[] = [];
  const speak = vi.fn((u: SpeechUtteranceLike) => { spoken.push(u); });
  const synthesis: SpeechSynthesisLike = { getVoices: () => voices, speak, cancel: vi.fn(), addEventListener: () => undefined, removeEventListener: () => undefined };
  const onError = vi.fn();
  const runtimes = options.kokoro === false ? [] : [createKokoroRuntime(p.kokoro)];
  const voice = createAgentVoice({ onError, ...options, runtimes }, {
    getSynthesis: () => synthesis,
    createUtterance: (text) => ({ text, voice: null, lang: "", rate: 1, pitch: 1, volume: 1, onend: null, onerror: null }),
    documentLang: () => "en-US",
    setTimeout: (fn, ms) => setTimeout(fn, ms),
    clearTimeout: (id) => clearTimeout(id),
    baseURI: () => "https://shop.test/app/",
    readManifest: () => ({ stt: [], tts: [KOKORO_MODEL], vadFile: null, runtimes: {} }),
    player: () => p.player,
  });
  const ctx = (sessionId = "s1", signal = new AbortController().signal): ToolContext => ({ app: {}, signal, sessionId });
  const say = (text: string, sessionId = "s1", signal?: AbortSignal) => voice.sayTool.execute({ text }, ctx(sessionId, signal));
  const turnOn = (sessionId = "s1") => { voice.toggle.onSessionChange?.(sessionId); void voice.toggle.pick(); };
  return { voice, p, say, turnOn, speak, spoken, onError };
}

/** Settles a promise into a box, so a test can check "not yet". */
function track<T>(promise: Promise<T>) {
  const box: { done: boolean; value?: T } = { done: false };
  void promise.then((v) => { box.done = true; box.value = v; });
  return box;
}

let warn: ReturnType<typeof vi.spyOn>;
beforeEach(() => { vi.useFakeTimers(); warn = vi.spyOn(console, "warn").mockImplementation(() => undefined); });
afterEach(() => { resetSpeechQueue(); vi.useRealTimers(); vi.restoreAllMocks(); });

describe("agentVoice with kokoro", () => {
  it("K1 kokoro false never creates an engine: the system voice speaks", async () => {
    const t = setup({ kokoro: false });
    t.turnOn();
    const r = track(t.say("Hello."));
    await flush();
    t.spoken[0].onend?.();
    await flush();
    expect(r.value).toEqual(OK);
    expect(t.p.kokoro).not.toHaveBeenCalled();
    expect(t.p.f.workers).toHaveLength(0);
  });

  it("K2 with kokoro the button is enabled without a system voice", () => {
    const t = setup({ kokoro: true }, page(), { voices: [] });
    t.voice.toggle.onSessionChange?.("s1");
    expect(t.voice.toggle.view?.().disabled).toBeFalsy();
    void t.voice.toggle.pick();
    expect(t.voice.isOn("s1")).toBe(true);
  });

  it("K3 the voice going on starts one load, with absolute folders", () => {
    const t = setup({ kokoro: { baseUrl: "assets/" } });
    t.turnOn();
    expect(t.p.f.workers).toHaveLength(1);
    expect(t.p.worker().posted[0]).toEqual({ type: "load", modelUrl: "https://shop.test/app/assets/models/", wasmUrl: "https://shop.test/app/assets/ort/" });
    void t.voice.toggle.pick(); // off
    void t.voice.toggle.pick(); // on again, still loading: no second worker
    expect(t.p.f.workers).toHaveLength(1);
  });

  it("K4 while loading the button shows the percent and a ring", async () => {
    const t = setup();
    t.turnOn();
    t.p.worker().emit({ type: "progress", loaded: 50, total: 100 });
    expect(t.voice.toggle.view?.()).toEqual({
      icon: "volume_up", label: "Turn off agent voice. Loading natural voice: 50%", tooltip: "Turn off agent voice. Loading natural voice: 50%", progress: 50,
    });
    t.p.worker().ready();
    await flush();
    expect(t.voice.toggle.view?.()).toEqual({ icon: "volume_up", label: "Turn off agent voice", tooltip: "Turn off agent voice" });
  });

  it("K5 ready: say plays Kokoro audio and never calls speechSynthesis", async () => {
    const t = setup();
    t.turnOn();
    t.p.worker().ready();
    const r = track(t.say("Looking up your orders now."));
    await t.p.drive();
    expect(r.value).toEqual(OK);
    expect(t.p.ctx.sources).toHaveLength(1);
    expect(t.speak).not.toHaveBeenCalled();
  });

  it("K6 three sentences: the second is asked before the first ends; none twice, none missing", async () => {
    const t = setup();
    t.turnOn();
    t.p.worker().ready();
    const r = track(t.say("One. Two. Three."));
    await flush();
    expect(t.p.worker().speaks()).toHaveLength(1);
    t.p.answerAll();
    await flush();
    expect(t.p.ctx.sources[0].started).toBe(true);
    expect(t.p.worker().speaks()).toHaveLength(2); // asked while piece 1 plays
    await t.p.drive();
    expect(r.value).toEqual(OK);
    expect(t.p.worker().speaks().map((m) => m.text.trim())).toEqual(["One.", "Two.", "Three."]);
    const firstSamples = t.p.ctx.sources.map((s) => s.buffer?.data?.[0]);
    expect(new Set(firstSamples).size).toBe(3); // each piece's own samples, once each
  });

  it("K7 600 characters without a full stop are spoken to the last word", async () => {
    const t = setup({ kokoro: true, maxChars: 700 });
    t.turnOn();
    t.p.worker().ready();
    const words = Array.from({ length: 120 }, (_, i) => `w${String(i).padStart(3, "0")}`).join(" "); // 599 chars
    const r = track(t.say(words));
    await t.p.drive();
    expect(r.value).toEqual(OK);
    const sent = t.p.worker().speaks().map((m) => m.text);
    expect(sent.length).toBe(3);
    expect(sent.join(" ").split(" ")).toEqual(words.split(" "));
  });

  it("K8 stop while loading returns Stopped. at once; the download goes on", async () => {
    const t = setup();
    t.turnOn();
    const c = new AbortController();
    const r = track(t.say("Hello.", "s1", c.signal));
    await flush();
    c.abort();
    await flush();
    expect(r.value).toEqual(STOPPED);
    expect(t.p.worker().terminated).toBe(false);
  });

  it("K9 voice off while loading returns the voice-off text at once", async () => {
    const t = setup();
    t.turnOn();
    const r = track(t.say("Hello."));
    await flush();
    t.voice.setOn("s1", false);
    await flush();
    expect(r.value).toEqual(OFF);
  });

  it("K10 stop while a piece is made: Stopped. at once, its late audio is not played", async () => {
    const t = setup();
    t.turnOn();
    t.p.worker().ready();
    const c = new AbortController();
    const r = track(t.say("Hello.", "s1", c.signal));
    await flush();
    c.abort();
    await flush();
    expect(r.value).toEqual(STOPPED);
    t.p.answerAll();
    await flush();
    expect(t.p.ctx.sources).toHaveLength(0);
  });

  it("K11 voice off while playing stops the source at once; no next piece plays", async () => {
    const t = setup();
    t.turnOn();
    t.p.worker().ready();
    const r = track(t.say("One. Two."));
    await flush();
    t.p.answerAll();
    await flush();
    t.voice.setOn("s1", false);
    await Promise.resolve();
    await Promise.resolve();
    expect(t.p.ctx.sources[0].stopped).toBe(true);
    await flush();
    expect(r.value).toEqual(OFF);
    t.p.answerAll();
    await flush();
    expect(t.p.ctx.sources).toHaveLength(1);
  });

  it("K12 stop between two pieces: Stopped. at once, the second piece never plays", async () => {
    const t = setup();
    t.turnOn();
    t.p.worker().ready();
    const c = new AbortController();
    const r = track(t.say("One. Two.", "s1", c.signal));
    await flush();
    const first = t.p.worker().speaks()[0];
    t.p.worker().answer(first.id);
    await flush();
    t.p.endAll(); // piece 1 ended, piece 2 not back yet
    await flush();
    c.abort();
    await flush();
    expect(r.value).toEqual(STOPPED);
    t.p.answerAll();
    await flush();
    expect(t.p.ctx.sources).toHaveLength(1);
  });

  it("K13 dispose of one of two panels stops only that panel; the other speaks with the same worker", async () => {
    const p = page();
    const a = setup({ kokoro: true }, p);
    const b = setup({ kokoro: true }, p);
    a.turnOn();
    b.turnOn("s2");
    p.worker().ready();
    const ra = track(a.say("One."));
    const rb = track(b.say("Two.", "s2"));
    await flush();
    p.answerAll();
    await flush();
    a.voice.toggle.dispose?.();
    await p.drive();
    expect(ra.value).toEqual(STOPPED);
    expect(rb.value).toEqual(OK);
    expect(p.f.workers).toHaveLength(1);
    expect(p.kokoro).toHaveBeenCalledTimes(2); // both voices asked; one engine (createPageKokoro memo)
  });

  it("K14 a load failure: the system voice speaks, onError once, one warning", async () => {
    const t = setup();
    t.turnOn();
    t.p.worker().emit({ type: "error", kind: "load", message: "kokoro-v1.0.onnx: HTTP 404" });
    const r = track(t.say("Hello."));
    await flush();
    expect(t.speak).toHaveBeenCalledTimes(1);
    t.spoken[0].onend?.();
    await flush();
    expect(r.value).toEqual(OK);
    const r2 = track(t.say("Again."));
    await flush();
    t.spoken[1].onend?.();
    await flush();
    expect(r2.value).toEqual(OK);
    expect(t.onError.mock.calls.filter(([e]) => e.code === "voice-load")).toHaveLength(1);
    expect(warn).toHaveBeenCalledTimes(1);
    expect(t.p.f.workers).toHaveLength(1); // say in "failed" starts no new attempt
  });

  it("K15 failed and no system voice: Speech is not available", async () => {
    const t = setup({ kokoro: true }, page(), { voices: [] });
    t.turnOn();
    t.p.worker().emit({ type: "error", kind: "load", message: "x" });
    const r = track(t.say("Hello."));
    await vi.advanceTimersByTimeAsync(5000);
    await flush();
    expect(r.value).toEqual(UNAVAILABLE);
  });

  it("K16 off and on after a failure tries again, and Kokoro works when the file is back", async () => {
    const t = setup();
    t.turnOn();
    t.p.worker().emit({ type: "error", kind: "load", message: "x" });
    await flush();
    void t.voice.toggle.pick(); // off
    void t.voice.toggle.pick(); // on
    expect(t.p.f.workers).toHaveLength(2);
    t.p.worker().ready();
    const r = track(t.say("Hello."));
    await t.p.drive();
    expect(r.value).toEqual(OK);
    expect(t.speak).not.toHaveBeenCalled();
  });

  it("K17 no progress for 2 * 20 s: the system voice speaks; speechSynthesis is not called before", async () => {
    const t = setup();
    t.turnOn();
    const r = track(t.say("Hello."));
    await vi.advanceTimersByTimeAsync(2 * LOAD_STALL_MS - 1);
    expect(t.speak).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(1);
    await flush();
    expect(t.speak).toHaveBeenCalledTimes(1);
    t.spoken[0].onend?.();
    await flush();
    expect(r.value).toEqual(OK);
  });

  it("K18 the 120 s limit while another panel waits: that panel loads again and speaks", async () => {
    const p = page();
    const a = setup({ kokoro: true }, p);
    const b = setup({ kokoro: true }, p);
    a.turnOn();
    b.turnOn("s2");
    p.worker().ready();
    const ra = track(a.say("One."));
    const rb = track(b.say("Two.", "s2"));
    await vi.advanceTimersByTimeAsync(PIECE_LIMIT_MS);
    await flush();
    expect(ra.value).toEqual(TIMEOUT);
    expect(a.onError).toHaveBeenCalledWith({ code: "timeout", message: "Speech timed out." });
    expect(p.f.workers[0].terminated).toBe(true);
    expect(p.f.workers).toHaveLength(2); // b entered the queue and loaded again
    p.worker().ready();
    await p.drive();
    expect(rb.value).toEqual(OK);
  });

  it("K19 one failed piece returns today's error and keeps the voice", async () => {
    const t = setup();
    t.turnOn();
    t.p.worker().ready();
    const r = track(t.say("Hello."));
    await flush();
    t.p.worker().emit({ type: "error", kind: "speak", id: t.p.worker().speaks()[0].id, message: "bad input" });
    await flush();
    expect(r.value).toEqual({ content: "Speech failed: bad input.", isError: true });
    expect(t.onError).toHaveBeenCalledWith({ code: "speech-failed", message: "Speech failed: bad input." });
    const r2 = track(t.say("Again."));
    await t.p.drive();
    expect(r2.value).toEqual(OK);
    expect(t.p.f.workers).toHaveLength(1);
  });

  it("K20 a blocked audio context: 5 s, then Speech failed: audio is blocked.", async () => {
    const p = page();
    p.ctx.state = "suspended";
    p.ctx.resumeWith = new Promise(() => undefined);
    const t = setup({ kokoro: true }, p);
    t.turnOn();
    p.worker().ready();
    const r = track(t.say("Hello."));
    await flush();
    p.answerAll();
    await vi.advanceTimersByTimeAsync(RESUME_LIMIT_MS);
    await flush();
    expect(r.value).toEqual(BLOCKED);
    expect(t.onError).toHaveBeenCalledWith({ code: "speech-failed", message: "Speech failed: audio is blocked." });
  });

  it("K21 a slow load never calls speechSynthesis.speak", async () => {
    const t = setup();
    t.turnOn();
    const r = track(t.say("Hello."));
    for (let i = 1; i <= 5; i++) {
      await vi.advanceTimersByTimeAsync(LOAD_STALL_MS - 1000);
      t.p.worker().emit({ type: "progress", loaded: i * 10, total: 100 });
    }
    t.p.worker().ready();
    await t.p.drive();
    expect(r.value).toEqual(OK);
    expect(t.speak).not.toHaveBeenCalled();
  });

  it("K22 two chats at once speak one after the other; off while queued returns the voice-off text", async () => {
    const t = setup();
    t.turnOn("s1");
    t.turnOn("s2");
    t.turnOn("s3");
    t.p.worker().ready();
    const r1 = track(t.say("One.", "s1"));
    const r2 = track(t.say("Two.", "s2"));
    const r3 = track(t.say("Three.", "s3"));
    await flush();
    expect(t.p.worker().speaks().map((m) => m.text)).toEqual(["One."]);
    t.voice.setOn("s3", false);
    await t.p.drive();
    expect([r1.value, r2.value, r3.value]).toEqual([OK, OK, OFF]);
    expect(t.p.worker().speaks().map((m) => m.text)).toEqual(["One.", "Two."]);
  });

  it("K23 a host voice that is not in models.json: the first voice, one warning", async () => {
    const t = setup({ kokoro: { voice: "zz_none" } });
    t.turnOn();
    t.p.worker().ready(["af_heart", "af_bella"]);
    await Promise.all([t.say("One."), t.say("Two."), t.p.drive()]);
    expect(t.p.worker().speaks().map((m) => m.voice)).toEqual(["af_heart", "af_heart"]);
    expect(warn).toHaveBeenCalledTimes(1);
  });

  it("K24 rate is the Kokoro speed; a known host voice is used", async () => {
    const t = setup({ kokoro: { voice: "af_bella" }, rate: 1.2 });
    t.turnOn();
    t.p.worker().ready(["af_heart", "af_bella"]);
    await Promise.all([t.say("One."), t.p.drive()]);
    expect(t.p.worker().speaks()[0]).toMatchObject({ voice: "af_bella", speed: 1.2 });
  });

  it("K25 Live turning the voice on while Kokoro speaks changes nothing", async () => {
    const t = setup();
    t.turnOn();
    t.p.worker().ready();
    const r = track(t.say("Hello."));
    await flush();
    t.p.answerAll();
    await flush();
    voiceLinks.get(t.voice)!.hold("s1"); // what live-mode.ts does
    await flush();
    expect(t.p.ctx.sources[0].stopped).toBe(false);
    expect(t.p.f.workers).toHaveLength(1);
    t.p.endAll();
    await flush();
    expect(r.value).toEqual(OK);
  });

  it("K26 defaultOn: opening a chat loads nothing; the first say loads and speaks", async () => {
    const t = setup({ kokoro: true, defaultOn: true });
    t.voice.toggle.onSessionChange?.("s1");
    t.voice.toggle.onSessionChange?.("s2");
    expect(t.p.f.workers).toHaveLength(0);
    expect(t.voice.toggle.view?.()).toEqual({ icon: "volume_up", label: "Turn off agent voice", tooltip: "Turn off agent voice" });
    const r = track(t.say("Hello.", "s2"));
    await flush();
    expect(t.p.f.workers).toHaveLength(1);
    expect(t.voice.toggle.view?.().progress).toBe(0);
    t.p.worker().ready();
    await t.p.drive();
    expect(r.value).toEqual(OK);
    expect(t.p.ctx.sources).toHaveLength(1);
  });

  it("K27 onError voice-load once per attempt", async () => {
    const t = setup();
    t.turnOn();
    t.p.worker().emit({ type: "error", kind: "load", message: "x" });
    await flush();
    void t.voice.toggle.pick();
    void t.voice.toggle.pick();
    t.p.worker().emit({ type: "error", kind: "load", message: "x" });
    await flush();
    expect(t.onError.mock.calls.filter(([e]) => e.code === "voice-load")).toHaveLength(2);
  });

  it("K28 a voice that never joined an attempt does not report it", async () => {
    const p = page();
    const a = setup({ kokoro: true }, p);
    const b = setup({ kokoro: true }, p);
    a.turnOn();
    p.worker().emit({ type: "error", kind: "load", message: "x" });
    await flush();
    expect(a.onError).toHaveBeenCalledTimes(1);
    expect(b.onError).not.toHaveBeenCalled();
  });

  it.each(["...", "!?", "👍", "12345"])("K29 say(%j) makes one piece and returns spoken", async (text) => {
    const t = setup();
    t.turnOn();
    t.p.worker().ready();
    const r = track(t.say(text));
    await t.p.drive();
    expect(r.value).toEqual(OK);
    expect(t.p.worker().speaks().map((m) => m.text)).toEqual([text]);
  });

  it("K30 the voice off: say returns the voice-off text and asks for nothing", async () => {
    const t = setup();
    t.voice.toggle.onSessionChange?.("s1");
    await expect(t.say("Hello.")).resolves.toEqual(OFF);
    expect(t.p.f.workers).toHaveLength(0);
  });

  it("K32 dispose of one voice ends the shared worker only when no other voice holds it", async () => {
    const p = page();
    const a = setup({ kokoro: true }, p);
    const b = setup({ kokoro: true }, p);
    a.turnOn("s1");
    b.turnOn("s2");
    p.worker().ready();
    const ra = track(a.say("One.", "s1"));
    await p.drive();
    expect(ra.value).toEqual(OK);
    const rb = track(b.say("Two.", "s2"));
    await p.drive();
    expect(rb.value).toEqual(OK);
    expect(p.f.workers).toHaveLength(1); // one page-wide Kokoro engine for both voices
    a.voice.toggle.dispose?.();
    expect(p.f.workers[0].terminated).toBe(false); // b still holds it
    b.voice.toggle.dispose?.();
    expect(p.f.workers[0].terminated).toBe(true);
  });

  it("K31 kokoro unset uses Kokoro with the default folders", () => {
    const t = setup({});
    t.turnOn();
    expect(t.p.f.workers).toHaveLength(1);
    expect(t.p.worker().posted[0]).toEqual({
      type: "load",
      modelUrl: "https://shop.test/web-agent-whisper/models/",
      wasmUrl: "https://shop.test/web-agent-whisper/ort/",
    });
  });
});
