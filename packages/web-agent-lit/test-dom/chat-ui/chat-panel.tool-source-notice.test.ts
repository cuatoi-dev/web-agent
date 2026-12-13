import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { AgentChatPanel } from "../../src/chat-ui/chat-panel.js";
import type {
  AgentSession,
  SessionMessage,
  SessionState,
  ToolSourceFailure,
} from "@cuatoi/web-agent-core";

if (!customElements.get("agent-chat-panel")) {
  customElements.define("agent-chat-panel", AgentChatPanel);
}

const MCP_FAIL: ToolSourceFailure = {
  name: "catalog",
  label: 'MCP server "catalog"',
  message: "HTTP 503",
};
const PLAIN_FAIL: ToolSourceFailure = { name: "plain", message: "boom" };

/** A minimal `AgentSession` mock, same shape as
 *  `chat-panel.notice.test.ts`'s `makeMockSession()`. */
function makeMockSession(): {
  session: AgentSession;
  push(next: Partial<SessionState>): void;
} {
  let state: SessionState = {
    activeSessionId: "session-1",
    sessions: [
      { id: "session-1", title: "Test Session", titleManual: false, createdAt: 0, updatedAt: 0, messageCount: 0 },
    ],
    messages: [],
    running: false,
    compacting: false,
    canCompact: false,
    error: undefined,
    contextWindow: { used: 0, total: 128000, percent: 0 },
    queuedMessages: [],
  } as unknown as SessionState;

  const subs: Array<(s: SessionState) => void> = [];
  const session = {
    getState: () => state,
    subscribe: (cb: (s: SessionState) => void) => {
      subs.push(cb);
      cb(state);
      return () => {
        const i = subs.indexOf(cb);
        if (i >= 0) subs.splice(i, 1);
      };
    },
    subscribeEvents: () => () => {},
    updateConfig: () => {},
    availableTools: () => [],
    retryLast: vi.fn(),
  } as unknown as AgentSession;

  return {
    session,
    push(next: Partial<SessionState>) {
      state = { ...state, ...next };
      for (const cb of subs) cb(state);
    },
  };
}

const noticeText = (el: Element | null) =>
  (el?.querySelector(".wa-notice-msg")?.textContent ?? "").replace(/\s+/g, " ").trim();

describe("AgentChatPanel — the tool-source failure notice", () => {
  let element: AgentChatPanel;
  let push: (next: Partial<SessionState>) => void;
  beforeEach(() => {
    element = document.createElement("agent-chat-panel");
    const mock = makeMockSession();
    push = (next) => mock.push(next);
    element.session = mock.session;
    document.body.appendChild(element);
  });

  afterEach(() => {
    element.remove();
  });

  it("renders one error notice per failure, with the MCP label", async () => {
    push({ toolSourceFailures: [MCP_FAIL] });
    await element.updateComplete;

    const notices = element.querySelectorAll(".wa-source-notices .wa-notice");
    expect(notices).toHaveLength(1);
    const notice = notices[0];
    expect(noticeText(notice)).toContain(
      'MCP server "catalog" is unavailable: HTTP 503. Its tools are off for this session.',
    );
    expect(notice.getAttribute("data-tone")).toBe("error");
    expect(notice.getAttribute("role")).toBe("alert");
    expect(notice.querySelector(".wa-notice-icon")?.textContent).toBe("⚠");
    expect(notice.querySelector(".wa-notice-dismiss")).not.toBeNull();
    expect(notice.querySelector(".wa-notice-retry")).toBeNull();
  });

  it('falls back to Tool source "<name>" without a label', async () => {
    push({ toolSourceFailures: [PLAIN_FAIL] });
    await element.updateComplete;

    const notice = element.querySelector(".wa-source-notices .wa-notice");
    expect(noticeText(notice)).toContain(
      'Tool source "plain" is unavailable: boom. Its tools are off for this session.',
    );
  });

  it("the slot sits directly above the message list", async () => {
    push({ toolSourceFailures: [MCP_FAIL] });
    await element.updateComplete;

    const slot = element.querySelector(".wa-source-notices")!;
    expect(slot.nextElementSibling?.classList.contains("messages-list")).toBe(true);
    expect(element.querySelector(".messages-list .wa-source-notices")).toBeNull();
  });

  it("Dismiss hides it; the same object stays hidden; a new object shows again", async () => {
    push({ toolSourceFailures: [MCP_FAIL] });
    await element.updateComplete;

    (element.querySelector(".wa-source-notices .wa-notice-dismiss") as HTMLButtonElement).click();
    await element.updateComplete;
    expect(element.querySelector(".wa-source-notices")).toBeNull();

    push({ toolSourceFailures: [MCP_FAIL] });
    await element.updateComplete;
    expect(element.querySelector(".wa-source-notices")).toBeNull();

    push({ toolSourceFailures: [{ ...MCP_FAIL }] });
    await element.updateComplete;
    expect(element.querySelectorAll(".wa-source-notices .wa-notice")).toHaveLength(1);
  });

  it("two failures render two notices in order", async () => {
    push({ toolSourceFailures: [MCP_FAIL, PLAIN_FAIL] });
    await element.updateComplete;

    const notices = element.querySelectorAll(".wa-source-notices .wa-notice");
    expect(notices).toHaveLength(2);
    expect(noticeText(notices[0])).toContain('MCP server "catalog"');
    expect(noticeText(notices[1])).toContain('Tool source "plain"');

    (notices[0].querySelector(".wa-notice-dismiss") as HTMLButtonElement).click();
    await element.updateComplete;

    const left = element.querySelectorAll(".wa-source-notices .wa-notice");
    expect(left).toHaveLength(1);
    expect(noticeText(left[0])).toContain('Tool source "plain"');
  });

  it("no failures renders no slot", async () => {
    await element.updateComplete;
    expect(element.querySelector(".wa-source-notices")).toBeNull();

    push({ toolSourceFailures: [] });
    await element.updateComplete;
    expect(element.querySelector(".wa-source-notices")).toBeNull();
  });

  it("a failed turn notice still renders inside the list alongside", async () => {
    const messages: SessionMessage[] = [
      { role: "user", text: "hi", failed: { message: "boom", retryable: true } },
    ];
    element.messages = messages;
    push({ toolSourceFailures: [MCP_FAIL] });
    await element.updateComplete;

    expect(element.querySelector(".messages-list .wa-notice .wa-notice-retry")).not.toBeNull();
    expect(element.querySelectorAll(".wa-source-notices .wa-notice")).toHaveLength(1);
  });
});
