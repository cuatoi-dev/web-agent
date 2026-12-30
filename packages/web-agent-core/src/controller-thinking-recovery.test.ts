import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { createAgentSession } from "./controller.js";
import type { SessionMeta, SessionRecordPage, SessionRecordRange, SessionStore, TurnFlushRecord } from "./loop/session-store.js";
import type { CustomToolDef } from "./tools/types.js";

const THINKING_PHRASE = "Invalid `signature` in `thinking` block";

function thinking400(messagePrefix = "messages.1.content.0: "): Response {
  return new Response(
    JSON.stringify({
      type: "error",
      error: {
        type: "invalid_request_error",
        message: `${messagePrefix}${THINKING_PHRASE}. The block is bound to a different conversation.`,
      },
    }),
    { status: 400, headers: { "Content-Type": "application/json" } },
  );
}

function replyWith(content: unknown[], stopReason = "end_turn"): Response {
  return new Response(
    JSON.stringify({
      id: "msg_test",
      type: "message",
      role: "assistant",
      model: "test-model",
      content,
      stop_reason: stopReason,
      stop_sequence: null,
      usage: { input_tokens: 10, output_tokens: 5 },
    }),
    { status: 200, headers: { "Content-Type": "application/json" } },
  );
}

function createScriptedFetch(
  handlers: Array<Response | ((body: Record<string, unknown>) => Response | Promise<Response>)>,
) {
  const bodies: Array<Record<string, unknown>> = [];
  const fetchMock = vi.fn((_url: RequestInfo | URL, init?: RequestInit) => {
    const raw = typeof init?.body === "string" ? init.body : "{}";
    const body = JSON.parse(raw) as Record<string, unknown>;
    bodies.push(body);
    const next = handlers.shift();
    if (!next) {
      return Promise.reject(new Error(`Unexpected fetch call #${bodies.length}`));
    }
    return Promise.resolve(typeof next === "function" ? next(body) : next);
  });
  return { fetchMock, bodies };
}

function lastAssistantText(session: ReturnType<typeof createAgentSession>): string {
  const msgs = session.getState().messages;
  const last = [...msgs].reverse().find((m) => m.role === "assistant");
  return last?.text ?? "";
}

function createInMemoryStore() {
  const metaStore: SessionMeta[] = [];
  const messagesStore: Record<string, TurnFlushRecord[]> = {};
  const store: SessionStore = {
    createSession(meta: SessionMeta) {
      metaStore.push(meta);
      return Promise.resolve();
    },
    appendRecords(sessionId: string, records: TurnFlushRecord[]) {
      if (!messagesStore[sessionId]) messagesStore[sessionId] = [];
      messagesStore[sessionId].push(...records);
      const idx = metaStore.findIndex((m) => m.id === sessionId);
      if (idx !== -1) metaStore[idx] = { ...metaStore[idx], lastSeq: messagesStore[sessionId].length };
      return Promise.resolve();
    },
    readRange(sessionId: string, range: SessionRecordRange): Promise<SessionRecordPage> {
      const all = messagesStore[sessionId] || [];
      const end = range.before ?? all.length;
      const start = Math.max(0, end - range.limit);
      return Promise.resolve({
        records: all.slice(start, end),
        cursor: start >= 1 ? start : undefined,
      });
    },
    truncateAfter(sessionId: string, seq: number) {
      messagesStore[sessionId] = (messagesStore[sessionId] || []).slice(0, seq);
      const idx = metaStore.findIndex((m) => m.id === sessionId);
      if (idx !== -1) metaStore[idx] = { ...metaStore[idx], lastSeq: seq };
      return Promise.resolve();
    },
    saveMeta(sessionId: string, meta: Partial<SessionMeta>) {
      const idx = metaStore.findIndex((m) => m.id === sessionId);
      if (idx !== -1) metaStore[idx] = { ...metaStore[idx], ...meta };
      return Promise.resolve();
    },
    loadAllMetadata() {
      return Promise.resolve([...metaStore]);
    },
    deleteByIds() {
      return Promise.resolve();
    },
  };
  return { store, messagesStore };
}

describe("controller thinking-mismatch recovery", () => {
  let warnSpy: ReturnType<typeof vi.spyOn>;

  beforeEach(() => {
    warnSpy = vi.spyOn(console, "warn").mockImplementation(() => {});
  });

  afterEach(() => {
    warnSpy.mockRestore();
  });

  it("recovers after a changed system prompt and keeps dropped blocks out on the next message", async () => {
    const { fetchMock, bodies } = createScriptedFetch([
      replyWith([
        { type: "thinking", thinking: "hmm", signature: "sig-one" },
        { type: "text", text: "first reply" },
      ]),
      thinking400(),
      replyWith([{ type: "text", text: "second reply" }]),
      replyWith([{ type: "text", text: "third reply" }]),
    ]);

    const session = createAgentSession({
      persist: false,
      maxRetries: 0,
      endpointType: "anthropic",
      baseURL: "http://localhost:9999/api/anthropic",
      model: "test-model",
      fetch: fetchMock,
    });

    await session.send([{ type: "text", text: "first" }]);
    session.updateConfig({ appendSystemPrompt: "Theme: light" });
    await session.send([{ type: "text", text: "second" }]);

    const state = session.getState();
    expect(fetchMock).toHaveBeenCalledTimes(3);
    expect(state.error).toBeUndefined();
    expect(lastAssistantText(session)).toBe("second reply");
    expect(state.messages.some((m) => Boolean(m.failed))).toBe(false);

    expect(bodies[0].messages).toHaveLength(1);
    expect(bodies[1].messages).toEqual([
      { role: "user", content: [{ type: "text", text: "first" }] },
      {
        role: "assistant",
        content: [
          { type: "thinking", thinking: "hmm", signature: "sig-one" },
          { type: "text", text: "first reply" },
        ],
      },
      { role: "user", content: [{ type: "text", text: "second", cache_control: { type: "ephemeral" } }] },
    ]);
    expect(bodies[2].messages).toEqual([
      { role: "user", content: [{ type: "text", text: "first" }] },
      { role: "assistant", content: [{ type: "text", text: "first reply" }] },
      { role: "user", content: [{ type: "text", text: "second", cache_control: { type: "ephemeral" } }] },
    ]);
    expect(bodies[2].system).toEqual(bodies[1].system);
    expect(JSON.stringify(bodies[2].messages)).not.toContain('"type":"thinking"');
    expect(warnSpy).toHaveBeenCalledTimes(1);

    await session.send([{ type: "text", text: "third" }]);
    expect(fetchMock).toHaveBeenCalledTimes(4);
    expect(JSON.stringify(bodies[3].messages)).not.toContain('"type":"thinking"');
    expect(session.getState().error).toBeUndefined();
    expect(lastAssistantText(session)).toBe("third reply");
  });

  it("reports Bad request (HTTP 400) when the retry also returns 400", async () => {
    const { fetchMock, bodies } = createScriptedFetch([
      replyWith([
        { type: "thinking", thinking: "hmm", signature: "sig-one" },
        { type: "text", text: "one" },
      ]),
      thinking400(),
      thinking400(),
      thinking400(),
    ]);

    const session = createAgentSession({
      persist: false,
      maxRetries: 0,
      endpointType: "anthropic",
      baseURL: "http://localhost:9999/api/anthropic",
      model: "test-model",
      fetch: fetchMock,
    });

    await session.send([{ type: "text", text: "first" }]);
    await session.send([{ type: "text", text: "second" }]);

    expect(fetchMock).toHaveBeenCalledTimes(3);
    expect(session.getState().error).toBe("Bad request (HTTP 400)");
    const last = session.getState().messages[session.getState().messages.length - 1];
    expect(last.failed?.retryable).toBe(false);

    await session.send([{ type: "text", text: "third" }]);
    expect(fetchMock).toHaveBeenCalledTimes(4);
    expect(JSON.stringify(bodies[3].messages)).not.toContain('"type":"thinking"');
  });

  it("does not retry a 400 with another message", async () => {
    const { fetchMock } = createScriptedFetch([
      replyWith([
        { type: "thinking", thinking: "hmm", signature: "sig-one" },
        { type: "text", text: "one" },
      ]),
      new Response(JSON.stringify({ error: { message: "Invalid request: temperature" } }), {
        status: 400,
        headers: { "Content-Type": "application/json" },
      }),
    ]);

    const session = createAgentSession({
      persist: false,
      maxRetries: 0,
      endpointType: "anthropic",
      baseURL: "http://localhost:9999/api/anthropic",
      model: "test-model",
      fetch: fetchMock,
    });

    await session.send([{ type: "text", text: "first" }]);
    await session.send([{ type: "text", text: "second" }]);

    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(session.getState().error).toBe("Bad request (HTTP 400)");
    expect(warnSpy).not.toHaveBeenCalled();
  });

  it("sends the same request with thinking blocks when there is no error", async () => {
    const { fetchMock, bodies } = createScriptedFetch([
      replyWith([
        { type: "thinking", thinking: "deep", signature: "sig-one" },
        { type: "text", text: "one" },
      ]),
      replyWith([{ type: "text", text: "two" }]),
    ]);

    const session = createAgentSession({
      persist: false,
      maxRetries: 0,
      endpointType: "anthropic",
      baseURL: "http://localhost:9999/api/anthropic",
      model: "test-model",
      fetch: fetchMock,
    });

    await session.send([{ type: "text", text: "first" }]);
    await session.send([{ type: "text", text: "second" }]);

    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect((bodies[1].messages as Array<{ content: unknown }>)[1].content).toEqual([
      { type: "thinking", thinking: "deep", signature: "sig-one" },
      { type: "text", text: "one" },
    ]);
    expect(warnSpy).not.toHaveBeenCalled();
  });

  it("retries inside a tool loop without running the tool twice", async () => {
    const probeExecute = vi.fn(() => Promise.resolve({ content: "probe ok" }));
    const probeTool: CustomToolDef = {
      name: "probe",
      description: "Test probe",
      inputSchema: { type: "object", properties: {} },
      execute: probeExecute,
    };

    const { fetchMock, bodies } = createScriptedFetch([
      replyWith(
        [
          { type: "thinking", thinking: "use probe", signature: "sig-tool" },
          { type: "tool_use", id: "call_1", name: "probe", input: {} },
        ],
        "tool_use",
      ),
      thinking400(),
      replyWith([{ type: "text", text: "done" }]),
    ]);

    const session = createAgentSession({
      persist: false,
      maxRetries: 0,
      endpointType: "anthropic",
      baseURL: "http://localhost:9999/api/anthropic",
      model: "test-model",
      tools: () => [probeTool],
      fetch: fetchMock,
    });

    await session.send([{ type: "text", text: "go" }]);

    expect(fetchMock).toHaveBeenCalledTimes(3);
    expect(probeExecute).toHaveBeenCalledTimes(1);
    expect(bodies[1].messages).toEqual([
      { role: "user", content: [{ type: "text", text: "go" }] },
      {
        role: "assistant",
        content: [
          { type: "thinking", thinking: "use probe", signature: "sig-tool" },
          { type: "tool_use", id: "call_1", name: "probe", input: {} },
        ],
      },
      {
        role: "user",
        content: [
          {
            type: "tool_result",
            tool_use_id: "call_1",
            content: "probe ok",
            cache_control: { type: "ephemeral" },
          },
        ],
      },
    ]);
    expect(bodies[2].messages).toEqual([
      { role: "user", content: [{ type: "text", text: "go" }] },
      {
        role: "assistant",
        content: [{ type: "tool_use", id: "call_1", name: "probe", input: {} }],
      },
      {
        role: "user",
        content: [
          {
            type: "tool_result",
            tool_use_id: "call_1",
            content: "probe ok",
            cache_control: { type: "ephemeral" },
          },
        ],
      },
    ]);
    expect(session.getState().error).toBeUndefined();
    expect(lastAssistantText(session)).toBe("done");
  });

  it("keeps droppedThinking across updateConfig and isolates sessions", async () => {
    const first = createScriptedFetch([
      replyWith([
        { type: "thinking", thinking: "a1", signature: "sig-a" },
        { type: "text", text: "a1" },
      ]),
      thinking400(),
      replyWith([{ type: "text", text: "a2" }]),
      replyWith([{ type: "text", text: "after-model-change" }]),
      replyWith([
        { type: "thinking", thinking: "b1", signature: "sig-chat-b" },
        { type: "text", text: "b1" },
      ]),
      thinking400(),
      replyWith([{ type: "text", text: "b2" }]),
    ]);

    const session1 = createAgentSession({
      persist: false,
      maxRetries: 0,
      endpointType: "anthropic",
      baseURL: "http://localhost:9999/api/anthropic",
      model: "test-model",
      fetch: first.fetchMock,
    });

    await session1.send([{ type: "text", text: "m1" }]);
    await session1.send([{ type: "text", text: "m2" }]);

    session1.updateConfig({ model: "other-model" });
    await session1.send([{ type: "text", text: "m3" }]);

    expect(first.bodies[3].model).toBe("other-model");
    expect(JSON.stringify(first.bodies[3].messages)).not.toContain('"type":"thinking"');

    // Separate session instance does not affect session1's set
    const second = createScriptedFetch([
      replyWith([
        { type: "thinking", thinking: "s2", signature: "sig-s2" },
        { type: "text", text: "s2" },
      ]),
      thinking400(),
      replyWith([{ type: "text", text: "s2-recovered" }]),
    ]);
    const session2 = createAgentSession({
      persist: false,
      maxRetries: 0,
      endpointType: "anthropic",
      baseURL: "http://localhost:9999/api/anthropic",
      model: "test-model",
      fetch: second.fetchMock,
    });
    await session2.send([{ type: "text", text: "s2-1" }]);
    await session2.send([{ type: "text", text: "s2-2" }]);
    expect(second.fetchMock).toHaveBeenCalledTimes(3);

    // New chat in session1 starts with an empty set
    await session1.createSession();
    await session1.send([{ type: "text", text: "chat-b-1" }]);
    await session1.send([{ type: "text", text: "chat-b-2" }]);
    expect(JSON.stringify(first.bodies[5].messages)).toContain("sig-chat-b");
    expect(JSON.stringify(first.bodies[6].messages)).not.toContain("sig-chat-b");
  });

  it("keeps thinking blocks in saved records and recovers after reload", async () => {
    const { store, messagesStore } = createInMemoryStore();
    const initial = createScriptedFetch([
      replyWith([
        { type: "thinking", thinking: "saved thought", signature: "sig-saved" },
        { type: "text", text: "one" },
      ]),
      thinking400(),
      replyWith([{ type: "text", text: "two" }]),
    ]);

    const session1 = createAgentSession({
      persist: true,
      sessionStore: store,
      maxRetries: 0,
      endpointType: "anthropic",
      baseURL: "http://localhost:9999/api/anthropic",
      model: "test-model",
      fetch: initial.fetchMock,
    });

    await session1.send([{ type: "text", text: "first" }]);
    await session1.send([{ type: "text", text: "second" }]);

    const allRecords = Object.values(messagesStore).flat();
    const serialized = JSON.stringify(allRecords);
    expect(serialized).toContain('"type":"thinking"');
    expect(serialized).toContain('"signature":"sig-saved"');

    const reloadBodies: Array<Record<string, unknown>> = [];
    const reloadFetch = vi.fn((_url: RequestInfo | URL, init?: RequestInit) => {
      const raw = typeof init?.body === "string" ? init.body : "{}";
      const body = JSON.parse(raw) as Record<string, unknown>;
      // Ignore fire-and-forget autoTitle request if present.
      const firstMsg = JSON.stringify((body.messages as Array<{ content: unknown }> | undefined)?.[0]?.content ?? "");
      if (firstMsg.includes("short UI title")) {
        return Promise.resolve(replyWith([{ type: "text", text: "Title" }]));
      }
      reloadBodies.push(body);
      if (JSON.stringify(body.messages).includes('"type":"thinking"')) {
        return Promise.resolve(thinking400());
      }
      return Promise.resolve(replyWith([{ type: "text", text: "after reload" }]));
    });

    const session2 = createAgentSession({
      persist: true,
      sessionStore: store,
      maxRetries: 0,
      endpointType: "anthropic",
      baseURL: "http://localhost:9999/api/anthropic",
      model: "test-model",
      fetch: reloadFetch,
    });
    await session2.initPromise;
    await session2.send([{ type: "text", text: "third" }]);

    expect(reloadBodies).toHaveLength(2);
    expect(JSON.stringify(reloadBodies[0].messages)).toContain("sig-saved");
    expect(JSON.stringify(reloadBodies[1].messages)).not.toContain('"type":"thinking"');
    expect(session2.getState().error).toBeUndefined();
    expect(lastAssistantText(session2)).toBe("after reload");
  });

  it("stops the turn when aborted during the retry", async () => {
    let callCount = 0;
    const fetchMock = vi.fn(() => {
      callCount++;
      if (callCount === 1) {
        return Promise.resolve(
          replyWith([
            { type: "thinking", thinking: "hmm", signature: "sig-one" },
            { type: "text", text: "one" },
          ]),
        );
      }
      if (callCount === 2) {
        return Promise.resolve(thinking400());
      }
      return new Promise<Response>(() => {});
    });

    const session = createAgentSession({
      persist: false,
      maxRetries: 0,
      endpointType: "anthropic",
      baseURL: "http://localhost:9999/api/anthropic",
      model: "test-model",
      fetch: fetchMock,
    });

    await session.send([{ type: "text", text: "first" }]);
    const pending = session.send([{ type: "text", text: "second" }]);

    while (callCount < 3) {
      await new Promise((r) => setTimeout(r, 10));
    }
    session.abort();
    await pending;

    const state = session.getState();
    expect(state.running).toBe(false);
    expect(state.error).toBe("Turn was aborted.");
    const last = state.messages[state.messages.length - 1];
    expect(last.failed?.retryable).toBe(false);
    expect(callCount).toBe(3);
    expect(warnSpy).toHaveBeenCalledTimes(1);
  });
});
