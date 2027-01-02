import { afterEach, describe, expect, it, vi } from "vitest";
import { createAgentSession } from "@cuatoi/web-agent-core";
import type { AgentSession, SessionMeta, SessionStore } from "@cuatoi/web-agent-core";
import { createAgentVoice } from "./voice.js";
import { voiceLinks } from "./links.js";
import { createPageKokoro } from "./kokoro-engine.js";
import { createKokoroRuntime } from "./kokoro-voice.js";
import { workerFactory } from "./kokoro-fakes.test-helpers.js";
import type { AgentVoice } from "./types.js";

const KEY = "agent-voice.on";
const KOKORO_MODEL = { id: "kokoro-v1.0", runtime: "kokoro", dir: "kokoro-v1.0", languages: ["en"], files: {} };

function memoryStore(stored: Record<string, boolean | undefined>) {
  let metas: SessionMeta[] = Object.entries(stored).map(([id, on]) => ({
    id, title: "", titleManual: false, createdAt: 1, updatedAt: 1, messageCount: 0,
    ...(on === undefined ? {} : { preferences: { [KEY]: on } }),
  }));
  const store: SessionStore = {
    createSession(m) { metas = [{ ...m }, ...metas]; return Promise.resolve(); },
    appendRecords: () => Promise.resolve(),
    readRange: () => Promise.resolve({ records: [] }),
    truncateAfter: () => Promise.resolve(),
    saveMeta(id, m) { metas = metas.map((x) => (x.id === id ? { ...x, ...m } : x)); return Promise.resolve(); },
    loadAllMetadata: () => Promise.resolve(metas.map((m) => ({ ...m }))),
    deleteByIds(ids) { metas = metas.filter((m) => !ids.includes(m.id)); return Promise.resolve(); },
  };
  return { store, saved: (id: string) => metas.find((m) => m.id === id)?.preferences?.[KEY] };
}

const sessions: AgentSession[] = [];
afterEach(() => { while (sessions.length) sessions.pop()!.dispose(); vi.restoreAllMocks(); });

/** One page load: a voice and a session, connected as the chat panel does it. */
function loadPage(store: SessionStore, defaultOn = false) {
  const factory = workerFactory();
  const engines = createPageKokoro({
    createWorker: factory.createWorker,
    setTimeout: (fn, ms) => setTimeout(fn, ms),
    clearTimeout: (id) => clearTimeout(id),
  });
  const voice: AgentVoice = createAgentVoice({ defaultOn, runtimes: [createKokoroRuntime(engines)] }, {
    getSynthesis: () => null,
    createUtterance: () => { throw new Error("the system voice is not used here"); },
    documentLang: () => "en-US",
    setTimeout: (fn, ms) => setTimeout(fn, ms),
    clearTimeout: (id) => clearTimeout(id),
    baseURI: () => "https://shop.test/",
    readManifest: () => ({ stt: [], tts: [KOKORO_MODEL], vadFile: null, runtimes: {} }),
    player: () => ({ play: () => Promise.resolve({ kind: "end" as const }), setVolume: () => undefined }),
  });
  const session = createAgentSession({
    persist: true, sessionStore: store, model: "test-model", endpointType: "anthropic",
    baseURL: "http://localhost:8080/api/anthropic/v1", fetch: vi.fn(),
  });
  sessions.push(session);
  voice.toggle.attachPreferences?.(session.preferences);
  let told = "";
  session.subscribe((s) => {
    if (!s.activeSessionId || s.activeSessionId === told) return;
    told = s.activeSessionId;
    voice.toggle.onSessionChange?.(told);
  });
  return {
    voice, session, link: voiceLinks.get(voice)!, workers: factory.workers,
    icon: () => voice.toggle.view?.().icon,
  };
}

describe("agentVoice state in the session preferences", () => {
  it("S1 a press is saved per chat and survives a reload, and the reload loads nothing", async () => {
    const m = memoryStore({ a: undefined, b: undefined });
    const p = loadPage(m.store);
    await p.session.initPromise;
    void p.voice.toggle.pick();
    expect(p.workers).toHaveLength(1);
    await p.session.switchSession("b");
    expect(p.icon()).toBe("volume_off");
    expect([m.saved("a"), m.saved("b")]).toEqual([true, undefined]);

    const again = loadPage(m.store);
    await again.session.initPromise;
    expect(again.icon()).toBe("volume_up");
    expect(again.voice.toggle.view?.().progress).toBeUndefined();
    expect(again.workers).toHaveLength(0);
  });

  it("S2 the first say in a chat with a stored on starts the load", async () => {
    const p = loadPage(memoryStore({ a: true }).store);
    await p.session.initPromise;
    const stop = new AbortController();
    const said = p.voice.sayTool.execute({ text: "Hello." }, { app: {}, signal: stop.signal, sessionId: "a" });
    await vi.waitFor(() => expect(p.workers).toHaveLength(1));
    expect(p.voice.toggle.view?.().progress).toBe(0);
    stop.abort();
    await said;
  });

  it("S3 a stored off wins over defaultOn; a chat without a value uses defaultOn", async () => {
    const p = loadPage(memoryStore({ a: false, b: undefined }).store, true);
    await p.session.initPromise;
    expect(p.voice.isOn("a")).toBe(false);
    await p.session.switchSession("b");
    expect(p.voice.isOn("b")).toBe(true);
    expect(p.workers).toHaveLength(0);
  });

  it("S4 setOn for a chat that is not open is saved when it opens, and loads nothing", async () => {
    const m = memoryStore({ a: undefined, b: undefined });
    const p = loadPage(m.store);
    await p.session.initPromise;
    p.voice.setOn("b", true);
    expect(p.voice.isOn("b")).toBe(true);
    expect([m.saved("a"), m.saved("b"), p.workers.length]).toEqual([undefined, undefined, 0]);
    await p.session.switchSession("b");
    expect([p.icon(), m.saved("b"), p.workers.length]).toEqual(["volume_up", true, 0]);
    p.voice.setOn("b", false);
    expect(m.saved("b")).toBe(false);
  });

  it.each([
    ["a new chat", {}],
    ["a restored chat with a stored off", { a: false }],
  ])("S5 a press before the first chat id stays on in %s", async (_name, stored) => {
    const m = memoryStore(stored);
    const p = loadPage(m.store);
    void p.voice.toggle.pick();
    expect(p.icon()).toBe("volume_up");
    await p.session.initPromise;
    const id = p.session.getState().activeSessionId;
    expect([p.icon(), p.voice.isOn(id), m.saved(id)]).toEqual(["volume_up", true, true]);
    await p.session.createSession();
    expect(p.icon()).toBe("volume_off");
  });

  it("S6 a hold saves nothing, loads the voice, and ends with the stored state", async () => {
    const m = memoryStore({ a: false, b: true });
    const p = loadPage(m.store);
    await p.session.initPromise;
    p.link.hold("a");
    expect([p.voice.isOn("a"), m.saved("a"), p.workers.length]).toEqual([true, false, 1]);
    p.link.release("a");
    expect([p.voice.isOn("a"), m.saved("a")]).toEqual([false, false]);
    await p.session.switchSession("b");
    p.link.hold("b");
    p.link.release("b");
    expect([p.voice.isOn("b"), m.saved("b")]).toEqual([true, true]);
  });

  it("S7 a hold loads the voice also when the stored state is on", async () => {
    const p = loadPage(memoryStore({ a: true }).store);
    await p.session.initPromise;
    p.link.hold("a");
    expect(p.workers).toHaveLength(1);
  });

  it("S8 a press during a hold is a choice and is saved", async () => {
    const m = memoryStore({ a: true });
    const p = loadPage(m.store);
    await p.session.initPromise;
    p.link.hold("a");
    void p.voice.toggle.pick();
    expect([p.icon(), m.saved("a")]).toEqual(["volume_off", false]);
    p.link.release("a");
    expect(p.voice.isOn("a")).toBe(false);
  });

  it("S9 a hold before the first chat id moves to that chat", async () => {
    const m = memoryStore({ a: undefined });
    const p = loadPage(m.store);
    p.link.hold("");
    await p.session.initPromise;
    expect([p.voice.isOn("a"), m.saved("a")]).toEqual([true, undefined]);
    p.link.release("a");
    expect(p.voice.isOn("a")).toBe(false);
  });
});
