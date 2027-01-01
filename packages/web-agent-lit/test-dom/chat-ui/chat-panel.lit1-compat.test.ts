// The panel on lit-html 1. In lit-html 1 the value `nothing` is an empty object:
// in an attribute it writes the text "[object Object]". This file renders the
// panel with every optional attribute absent, present and absent again, and
// looks for that text, and for "undefined", in every attribute and text node.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type {
  AgentSession, AttachmentProvider, AttachmentProviderView, SessionMessage, SessionState,
} from "@cuatoi/web-agent-core";
import { AgentChatPanel } from "../../src/chat-ui/chat-panel.js";

if (!customElements.get("agent-chat-panel")) customElements.define("agent-chat-panel", AgentChatPanel);

function makeSession() {
  const state = {
    activeSessionId: "s1",
    sessions: [{ id: "s1", title: "One", titleManual: false, createdAt: 1, updatedAt: 1, messageCount: 0 }],
    messages: [], running: false, compacting: false, canCompact: false, error: undefined,
    contextWindow: { used: 0, total: 1000, percent: 0 }, queuedMessages: [],
  } as unknown as SessionState;
  const subscribers = new Set<(s: SessionState) => void>();
  const session = {
    getState: () => state,
    subscribe(cb: (s: SessionState) => void) { subscribers.add(cb); cb(state); return () => subscribers.delete(cb); },
    subscribeEvents: () => () => {},
    updateConfig: () => {},
    availableTools: () => [],
    getAttachmentProviders: () => [],
    commands: () => [],
    pendingCounts: () => ({ schedules: 0, reminders: 0, total: 0 }),
    todos: () => [],
    refreshSessions: () => Promise.resolve(),
    autoTitle: () => Promise.resolve(),
  } as unknown as AgentSession;
  const emit = (patch: Partial<SessionState>) => {
    Object.assign(state, patch);
    for (const cb of subscribers) cb({ ...state });
  };
  return { session, emit };
}

function makeProvider(id: string, over: Partial<AttachmentProvider> = {}) {
  let view: AttachmentProviderView = {};
  let changed = () => {};
  const provider: AttachmentProvider = {
    id, label: "Dictate", icon: "mic", pick: vi.fn(),
    hasPending: () => false, onUserPrompt: () => undefined,
    view: () => view,
    subscribe(listener) { changed = listener; return () => {}; },
    ...over,
  };
  return { provider, setView(v: AttachmentProviderView) { view = v; changed(); } };
}

/** Every element under `root`, also inside shadow roots. */
function allElements(root: ParentNode): Element[] {
  const out: Element[] = [];
  const walk = (node: ParentNode) => {
    for (const el of Array.from(node.querySelectorAll("*"))) {
      out.push(el);
      if (el.shadowRoot) walk(el.shadowRoot);
    }
  };
  walk(root);
  return out;
}

/** Each attribute value and text node that holds a leaked value. */
function leaks(root: ParentNode): string[] {
  const bad = /\[object Object\]|undefined/;
  const found: string[] = [];
  for (const el of allElements(root)) {
    for (const a of Array.from(el.attributes)) {
      if (bad.test(a.value)) found.push(`<${el.localName} ${a.name}="${a.value}">`);
    }
    for (const n of Array.from(el.childNodes)) {
      if (n.nodeType === Node.TEXT_NODE && bad.test(n.textContent ?? "")) {
        found.push(`<${el.localName}> text "${n.textContent}"`);
      }
    }
  }
  return found;
}

describe("AgentChatPanel on lit-html 1", () => {
  let panel: AgentChatPanel;
  let emit: (patch: Partial<SessionState>) => void;

  async function mount(providers: AttachmentProvider[] = []) {
    const made = makeSession();
    emit = made.emit;
    panel = document.createElement("agent-chat-panel");
    panel.session = made.session;
    panel.imageInput = false;
    panel.attachmentProviders = providers;
    document.body.appendChild(panel);
    await panel.updateComplete;
  }
  const host = (id: string) => panel.querySelector<HTMLElement>(`.composer-controls [data-attachment-provider="${id}"]`)!;
  async function change(p: ReturnType<typeof makeProvider>, v: AttachmentProviderView) {
    p.setView(v);
    await panel.updateComplete;
  }

  beforeEach(() => { document.body.innerHTML = ""; });
  afterEach(() => { panel?.remove(); vi.restoreAllMocks(); });

  it("a provider button has no badge, ring or tooltip until the provider gives one, then loses them again", async () => {
    const a = makeProvider("a");
    await mount([a.provider]);
    const absent = () => {
      expect(host("a").hasAttribute("data-badge")).toBe(false);
      expect(host("a").hasAttribute("data-progress")).toBe(false);
      expect(host("a").hasAttribute("title")).toBe(false);
      expect(panel.querySelector("wa-menu.wa-attach-menu")!.hasAttribute("anchor-id")).toBe(false);
      expect(leaks(panel)).toEqual([]);
    };
    absent();

    await change(a, { badge: "VI", progress: 40, tooltip: "Listening" });
    expect(host("a").getAttribute("data-badge")).toBe("VI");
    expect(host("a").getAttribute("data-progress")).toBe("40");
    expect(host("a").getAttribute("title")).toBe("Listening");
    expect(leaks(panel)).toEqual([]);

    await change(a, {});
    absent();
  });

  it("a provider with its own element carries no leaked value through the same changes", async () => {
    const element = document.createElement("button");
    const a = makeProvider("a");
    await mount([a.provider]);
    await change(a, { element });
    expect(element.hasAttribute("data-badge")).toBe(false);
    await change(a, { element, badge: "VI", tooltip: "Tip" });
    expect(element.getAttribute("data-badge")).toBe("VI");
    await change(a, { element });
    expect(element.hasAttribute("data-badge")).toBe(false);
    expect(element.hasAttribute("title")).toBe(false);
    expect(leaks(panel)).toEqual([]);
  });

  it("an error notice and an info notice carry no leaked value and a real aria-live", async () => {
    await mount();
    emit({ messages: [{ role: "user", text: "one", failed: { message: "boom", retryable: true } }] });
    await panel.updateComplete;
    const error = panel.querySelector(".wa-notice")!;
    expect(error.getAttribute("data-tone")).toBe("error");
    expect(error.hasAttribute("aria-live")).toBe(false);
    expect(leaks(panel)).toEqual([]);

    emit({ messages: [{ role: "user", text: "two", notice: { message: "The model ended its turn.", retryable: true } }] });
    await panel.updateComplete;
    const info = panel.querySelector(".wa-notice")!;
    expect(info.getAttribute("data-tone")).toBe("info");
    expect(info.getAttribute("aria-live")).toBe("polite");
    expect(leaks(panel)).toEqual([]);
  });

  it("a chat with messages, tool steps, the panel menu and the history carries no leaked value", async () => {
    await mount([makeProvider("a").provider, makeProvider("b").provider]);
    const done = { kind: "tool" as const, audit: { ts: 1, name: "lookup", input: {}, outcomeSummary: "ok", failed: false } };
    const running = { kind: "tool" as const, audit: { ts: 2, name: "fetch", input: {} } };
    emit({
      running: true,
      messages: [
        { role: "user", text: "Question" },
        { role: "assistant", text: "Answer", parts: [{ kind: "text", text: "Answer" }, done, running], pending: true },
      ] as unknown as SessionMessage[],
    });
    await panel.updateComplete;
    await Promise.all(Array.from(panel.querySelectorAll<HTMLElement & { updateComplete: Promise<unknown> }>("agent-message-view"))
      .map((el) => el.updateComplete));
    expect(panel.querySelector(".tool-step")).not.toBeNull();
    expect(leaks(panel)).toEqual([]);

    panel.menuOpen = true;
    await panel.updateComplete;
    expect(panel.querySelector("wa-menu")).not.toBeNull();
    expect(leaks(panel)).toEqual([]);

    (panel as AgentChatPanel & { _toggleHistoryPanel(): void })._toggleHistoryPanel();
    await panel.updateComplete;
    expect(panel.querySelector(".wa-history-row")).not.toBeNull();
    expect(leaks(panel)).toEqual([]);
  });
});
