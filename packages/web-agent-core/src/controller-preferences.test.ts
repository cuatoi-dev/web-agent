import { afterEach, describe, expect, it, vi } from "vitest";
import { createAgentSession } from "./controller.js";
import type { AgentSession } from "./controller.js";
import type { SessionMeta, SessionStore } from "./loop/session-store.js";

const meta = (id: string, preferences?: Record<string, unknown>): SessionMeta => ({
  id, title: "", titleManual: false, createdAt: 1, updatedAt: 1, messageCount: 0,
  ...(preferences ? { preferences } : {}),
});

/** A session store in memory. It returns copies, as a real backend does. */
function memoryStore(initial: SessionMeta[] = []) {
  let metas = initial.map((m) => ({ ...m }));
  const saves: { id: string; meta: Partial<SessionMeta> }[] = [];
  const store: SessionStore = {
    createSession(m) { metas = [{ ...m }, ...metas]; return Promise.resolve(); },
    appendRecords: () => Promise.resolve(),
    readRange: () => Promise.resolve({ records: [] }),
    truncateAfter: () => Promise.resolve(),
    saveMeta(id, m) {
      saves.push({ id, meta: m });
      metas = metas.map((x) => (x.id === id ? { ...x, ...m } : x));
      return Promise.resolve();
    },
    loadAllMetadata: () => Promise.resolve(metas.map((m) => ({ ...m }))),
    deleteByIds(ids) { metas = metas.filter((m) => !ids.includes(m.id)); return Promise.resolve(); },
  };
  return { store, saves, find: (id: string) => metas.find((m) => m.id === id) };
}

const start = (sessionStore: SessionStore): AgentSession => createAgentSession({
  persist: true, sessionStore, model: "test-model", endpointType: "anthropic",
  baseURL: "http://localhost:8080/api/anthropic/v1", fetch: vi.fn(),
});
const activeId = (s: AgentSession) => s.getState().activeSessionId;
const tick = () => new Promise((resolve) => setTimeout(resolve, 0));

describe("session preferences", () => {
  const open: AgentSession[] = [];
  const session = (store: SessionStore) => { const s = start(store); open.push(s); return s; };
  afterEach(() => { while (open.length) open.pop()!.dispose(); vi.restoreAllMocks(); });

  it("P1 set is readable at once and saves the whole object, once; undefined removes the key", async () => {
    const m = memoryStore([meta("a")]);
    const s = session(m.store);
    await s.initPromise;
    expect(s.preferences.get("x")).toBeUndefined();

    s.preferences.set("x", 1);
    expect(s.preferences.get("x")).toBe(1);
    s.preferences.set("y", { z: [2] });
    s.preferences.set("x", undefined);
    expect(m.saves).toEqual([
      { id: "a", meta: { preferences: { x: 1 } } },
      { id: "a", meta: { preferences: { x: 1, y: { z: [2] } } } },
      { id: "a", meta: { preferences: { y: { z: [2] } } } },
    ]);
    expect(m.find("a")!.updatedAt).toBe(1);
  });

  it("P2 two chats keep two values, and both survive a reload", async () => {
    const m = memoryStore([meta("a"), meta("b")]);
    const s = session(m.store);
    await s.initPromise;
    s.preferences.set("lang", "vi");
    await s.switchSession("b");
    expect(s.preferences.get("lang")).toBeUndefined();
    s.preferences.set("lang", "zh");

    const reloaded = session(m.store);
    await reloaded.initPromise;
    expect([activeId(reloaded), reloaded.preferences.get("lang")]).toEqual(["a", "vi"]);
    await reloaded.switchSession("b");
    expect(reloaded.preferences.get("lang")).toBe("zh");
    await reloaded.createSession();
    expect(reloaded.preferences.get("lang")).toBeUndefined();
  });

  it("P3 values set before the first chat go into it once and win over stored ones", async () => {
    const m = memoryStore([meta("a", { on: false, kept: 1 }), meta("b")]);
    const s = session(m.store);
    s.preferences.set("on", true);
    expect(activeId(s)).toBe("");
    expect(s.preferences.get("on")).toBe(true);
    expect(m.saves).toEqual([]);
    await s.initPromise;
    expect(s.preferences.get("on")).toBe(true);
    expect(m.saves).toEqual([{ id: "a", meta: { preferences: { on: true, kept: 1 } } }]);
    await s.switchSession("b");
    expect(s.preferences.get("on")).toBeUndefined();
    expect(m.saves).toHaveLength(1);
  });

  it("P4 a listener that sees a new chat id can already read that chat's preferences", async () => {
    const m = memoryStore([meta("a", { k: "A" }), meta("b", { k: "B" })]);
    const s = session(m.store);
    const seen: unknown[] = [];
    let last = "";
    s.subscribe((state) => {
      if (!state.activeSessionId || state.activeSessionId === last) return;
      last = state.activeSessionId;
      seen.push(s.preferences.get("k"));
    });
    await s.initPromise;
    await s.switchSession("b");
    await s.createSession();
    expect(seen).toEqual(["A", "B", undefined]);
  });

  it.each([
    ["rejects", () => Promise.reject(new Error("offline"))],
    ["throws", () => { throw new Error("offline"); }],
    ["is missing", undefined],
  ])("P5 when saveMeta %s, the value stays and the error is logged", async (_name, saveMeta) => {
    const log = vi.spyOn(console, "error").mockImplementation(() => undefined);
    const m = memoryStore([meta("a"), meta("b")]);
    const s = session({ ...m.store, saveMeta } as unknown as SessionStore);
    await s.initPromise;
    s.preferences.set("on", true);
    await tick();
    expect(log).toHaveBeenCalledWith("[preferences] saveMeta failed:", expect.any(Error));
    await s.switchSession("b");
    await s.switchSession("a");
    expect(s.preferences.get("on")).toBe(true);
  });

  it("P6 a chat change during a slow save leaves the value in the old chat", async () => {
    const m = memoryStore([meta("a"), meta("b")]);
    let finish!: () => void;
    const gate = new Promise<void>((resolve) => { finish = resolve; });
    const s = session({ ...m.store, saveMeta: async (id, x) => { await gate; await m.store.saveMeta(id, x); } });
    await s.initPromise;
    s.preferences.set("on", true);
    await s.switchSession("b");
    expect(s.preferences.get("on")).toBeUndefined();
    finish();
    await tick();
    expect(m.find("a")!.preferences).toEqual({ on: true });
    expect(m.find("b")!.preferences).toBeUndefined();
  });

  it("P7 deleting the active chat deletes its preferences", async () => {
    const m = memoryStore([meta("a")]);
    const s = session(m.store);
    await s.initPromise;
    s.preferences.set("on", true);
    await s.deleteSession("a");
    expect(activeId(s)).not.toBe("a");
    expect(s.preferences.get("on")).toBeUndefined();
    expect(m.find("a")).toBeUndefined();
  });

  it("P8 with a store that drops the field, the value lasts until the reload", async () => {
    const m = memoryStore([meta("a"), meta("b")]);
    const dropping: SessionStore = { ...m.store, saveMeta: () => Promise.resolve() };
    const s = session(dropping);
    await s.initPromise;
    s.preferences.set("on", true);
    await s.switchSession("b");
    await s.switchSession("a");
    expect(s.preferences.get("on")).toBe(true);
    const reloaded = session(dropping);
    await reloaded.initPromise;
    expect(reloaded.preferences.get("on")).toBeUndefined();
  });
});
