// The `AttachmentProvider.onSessionChange` seam: the panel tells each resolved
// provider the active chat id once per change.
import { describe, it, expect, afterEach, vi } from "vitest";
import { AgentChatPanel } from "../../src/chat-ui/chat-panel.js";
import type { AgentSession, AttachmentProvider, SessionState } from "@cuatoi/web-agent-core";

if (!customElements.get("agent-chat-panel")) {
  customElements.define("agent-chat-panel", AgentChatPanel);
}

function makeSession(initialId: string, extraSessions: string[] = []) {
  const ids = [initialId, ...extraSessions].filter(Boolean);
  const state = {
    activeSessionId: initialId,
    sessions: ids.map((id) => ({ id, title: id, titleManual: false, createdAt: 0, updatedAt: 0, messageCount: 0 })),
    messages: [],
    running: false,
    compacting: false,
    canCompact: false,
    error: undefined,
    contextWindow: { used: 0, total: 128000, percent: 0 },
    queuedMessages: [],
  } as unknown as SessionState;
  const subscribers = new Set<(s: SessionState) => void>();
  const session = {
    getState: () => state,
    subscribe: (cb: (s: SessionState) => void) => {
      subscribers.add(cb);
      cb(state);
      return () => { subscribers.delete(cb); };
    },
    subscribeEvents: () => () => {},
    updateConfig: () => {},
    availableTools: () => [],
    getAttachmentProviders: () => [],
  } as unknown as AgentSession;
  const emit = (patch: Partial<SessionState>): void => {
    Object.assign(state, patch);
    for (const cb of [...subscribers]) cb({ ...state });
  };
  return { session, state, emit };
}

function mkProvider(id: string, onSessionChange?: (sessionId: string) => void): AttachmentProvider {
  return {
    id,
    label: `${id} provider`,
    icon: "attach_file",
    pick: () => {},
    hasPending: () => false,
    onUserPrompt: () => undefined,
    ...(onSessionChange ? { onSessionChange } : {}),
  };
}

async function mount(session: AgentSession, providers: AttachmentProvider[] = []): Promise<AgentChatPanel> {
  const element = document.createElement("agent-chat-panel");
  element.session = session;
  element.imageInput = false;
  element.attachmentProviders = providers;
  document.body.appendChild(element);
  await element.updateComplete;
  return element;
}

describe("AgentChatPanel — AttachmentProvider.onSessionChange", () => {
  let element: AgentChatPanel | undefined;

  afterEach(() => {
    element?.remove();
    element = undefined;
    vi.restoreAllMocks();
  });

  it("calls onSessionChange once at start for a provider set before connect", async () => {
    const { session } = makeSession("session-1");
    const seen: string[] = [];
    element = await mount(session, [mkProvider("voice", (id) => seen.push(id))]);
    expect(seen).toEqual(["session-1"]);
  });

  it("calls once per new chat and per switch, and not again on an unrelated state update", async () => {
    const { session, emit } = makeSession("session-1", ["session-2"]);
    const seen: string[] = [];
    element = await mount(session, [mkProvider("voice", (id) => seen.push(id))]);

    emit({ activeSessionId: "session-2", running: true });
    await element.updateComplete;
    expect(seen).toEqual(["session-1", "session-2"]);

    emit({ activeSessionId: "session-1", running: false });
    await element.updateComplete;
    expect(seen).toEqual(["session-1", "session-2", "session-1"]);

    emit({ running: true });
    await element.updateComplete;
    expect(seen).toEqual(["session-1", "session-2", "session-1"]);
  });

  it("tells a provider added later the current chat exactly once", async () => {
    const { session, emit } = makeSession("session-1", ["session-2"]);
    const first: string[] = [];
    const second: string[] = [];
    element = await mount(session, [mkProvider("first", (id) => first.push(id))]);
    emit({ activeSessionId: "session-2" });
    await element.updateComplete;

    element.attachmentProviders = [
      mkProvider("first", (id) => first.push(id)),
      mkProvider("second", (id) => second.push(id)),
    ];
    await element.updateComplete;
    expect(second).toEqual(["session-2"]);

    emit({ running: true });
    await element.updateComplete;
    expect(second).toEqual(["session-2"]);
  });

  it("tells a swapped provider object with the same id the current chat again", async () => {
    const { session } = makeSession("session-1");
    const first: string[] = [];
    const second: string[] = [];
    element = await mount(session, [mkProvider("voice", (id) => first.push(id))]);
    expect(first).toEqual(["session-1"]);

    element.attachmentProviders = [mkProvider("voice", (id) => second.push(id))];
    await element.updateComplete;
    expect(second).toEqual(["session-1"]);
  });

  it("tells a session-registered provider once, and not again on later state updates", async () => {
    const { session, emit } = makeSession("session-1");
    const seen: string[] = [];
    const picker = mkProvider("picker", (id) => seen.push(id));
    (session as unknown as { getAttachmentProviders: () => AttachmentProvider[] })
      .getAttachmentProviders = () => [picker];

    element = await mount(session, []);
    expect(seen).toEqual(["session-1"]);

    emit({ running: true });
    await element.updateComplete;
    emit({ running: false });
    await element.updateComplete;
    expect(seen).toEqual(["session-1"]);
  });

  it("tells nobody while activeSessionId is empty, then tells the next id once", async () => {
    const { session, emit } = makeSession("session-1", ["session-3"]);
    const seen: string[] = [];
    element = await mount(session, [mkProvider("voice", (id) => seen.push(id))]);

    emit({ activeSessionId: "" });
    await element.updateComplete;
    expect(seen).toEqual(["session-1"]);

    emit({ activeSessionId: "session-3" });
    await element.updateComplete;
    expect(seen).toEqual(["session-1", "session-3"]);
  });

  it("a provider without onSessionChange still renders and picks as before", async () => {
    const { session } = makeSession("session-1");
    let picked = 0;
    const plain: AttachmentProvider = {
      id: "plain",
      label: "Plain provider",
      icon: "attach_file",
      pick: () => { picked += 1; },
      hasPending: () => false,
      onUserPrompt: () => undefined,
    };
    element = await mount(session, [plain]);
    const btn = element.querySelector('wa-icon-button[data-attachment-provider="plain"] button') as HTMLButtonElement;
    expect(btn).not.toBeNull();
    btn.click();
    expect(picked).toBe(1);
  });

  it("a throwing onSessionChange is logged and does not break the panel or the other providers", async () => {
    const { session } = makeSession("session-1");
    const errSpy = vi.spyOn(console, "error").mockImplementation(() => {});
    const seen: string[] = [];
    const boom: AttachmentProvider = {
      ...mkProvider("boom"),
      onSessionChange: () => { throw new Error("boom"); },
    };
    element = await mount(session, [boom, mkProvider("ok", (id) => seen.push(id))]);

    expect(seen).toEqual(["session-1"]);
    expect(errSpy).toHaveBeenCalledWith(
      expect.stringContaining('attachment provider "boom" onSessionChange threw'),
      expect.any(Error),
    );
    expect(element.querySelector('wa-icon-button[data-attachment-provider="boom"]')).not.toBeNull();
    expect(element.querySelector('wa-icon-button[data-attachment-provider="ok"]')).not.toBeNull();
  });
});
