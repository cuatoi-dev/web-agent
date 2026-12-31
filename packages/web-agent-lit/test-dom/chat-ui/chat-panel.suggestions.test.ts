import { describe, it, expect, vi, afterEach } from "vitest";
import { AgentChatPanel } from "../../src/chat-ui/chat-panel.js";
import type { ChatSuggestion } from "../../src/chat-ui/types.js";
import { setMockScript } from "@cuatoi/web-agent-core";

if (!customElements.get("agent-chat-panel")) {
  customElements.define("agent-chat-panel", AgentChatPanel);
}

const THREE: ChatSuggestion[] = [{ label: "A" }, { label: "B", prompt: "Do B" }, { label: "C" }];
const ORDER_PROMPT = "Find my most recent order and tell me its status.";

/** A connected panel on a REAL core session (mock endpoint). */
async function mountRealPanel(before?: (p: AgentChatPanel) => void): Promise<AgentChatPanel> {
  const panel = document.createElement("agent-chat-panel");
  panel.config = { persist: false };
  panel.type = "mock";
  panel.model = "m1";
  before?.(panel);
  document.body.appendChild(panel);
  await panel.session!.initPromise;
  await panel.updateComplete;
  return panel;
}

const mountWith = (suggestions?: ChatSuggestion[]) =>
  mountRealPanel((p) => { p.suggestions = suggestions; });

const buttons = (p: AgentChatPanel) =>
  Array.from(p.querySelectorAll<HTMLElement & { label: string }>(".suggestions wa-button.suggestion"));
const labels = (p: AgentChatPanel) => buttons(p).map((b) => b.label);
const listClass = (p: AgentChatPanel) => p.querySelector(".messages-list")!.className.trim();

/** Clicks the first suggestion and returns the first user message text. */
async function clickAndReadUserText(panel: AgentChatPanel): Promise<string | undefined> {
  panel.querySelector<HTMLButtonElement>(".suggestion button")!.click();
  await vi.waitFor(() => expect(panel.session!.getState().messages.length).toBeGreaterThanOrEqual(2));
  await vi.waitFor(() => expect(panel.running).toBe(false));
  await panel.updateComplete;
  const first = panel.session!.getState().messages[0];
  expect(first.role).toBe("user");
  return first.text;
}

describe("AgentChatPanel — prompt suggestions", () => {
  afterEach(() => {
    document.body.innerHTML = "";
    vi.restoreAllMocks();
  });

  it("shows 3 buttons and no hint text on an empty session", async () => {
    const panel = await mountWith(THREE);
    expect(labels(panel)).toEqual(["A", "B", "C"]);
    const text = panel.querySelector(".suggestions")!.textContent.replace(/\s+/g, "");
    expect(text).toBe("ABC");
    expect(panel.querySelector(".messages-list")!.classList.contains("has-suggestions")).toBe(true);
  });

  it("sends the prompt, not the label, and removes the buttons", async () => {
    setMockScript([{ text: "ok", finishReason: "stop" }]);
    const panel = await mountWith([{ label: "Track my last order", prompt: ORDER_PROMPT }]);
    expect(await clickAndReadUserText(panel)).toBe(ORDER_PROMPT);
    expect(panel.querySelector(".suggestions")).toBeNull();
  });

  it("sends the label when there is no prompt", async () => {
    setMockScript([{ text: "ok", finishReason: "stop" }]);
    const panel = await mountWith([{ label: "What toys are on sale?" }]);
    expect(await clickAndReadUserText(panel)).toBe("What toys are on sale?");
  });

  it("sends the label when the prompt is blank", async () => {
    setMockScript([{ text: "ok", finishReason: "stop" }]);
    const panel = await mountWith([{ label: "Show all cats", prompt: "   " }]);
    expect(await clickAndReadUserText(panel)).toBe("Show all cats");
  });

  it("runs a slash-command suggestion as a command", async () => {
    const panel = await mountWith([{ label: "/compact" }]);
    const send = vi.spyOn(panel, "send");
    panel.querySelector<HTMLButtonElement>(".suggestion button")!.click();
    expect(send).toHaveBeenCalledWith("/compact");
    await expect(send.mock.results[0].value).resolves.toMatchObject({ ran: "command" });
  });

  it("skips blank labels and shows at most the first 3 of the rest", async () => {
    const panel = await mountWith([
      { label: "one" }, { label: "   " }, { label: "three" }, { label: "four" }, { label: "five" },
    ]);
    expect(labels(panel)).toEqual(["one", "three", "four"]);
  });

  it("shows 1 button for a list of 1", async () => {
    const panel = await mountWith([{ label: "Only" }]);
    expect(labels(panel)).toEqual(["Only"]);
  });

  it("renders nothing when every label is blank", async () => {
    const panel = await mountWith([{ label: "" }, { label: "  " }]);
    expect(panel.querySelector(".suggestions")).toBeNull();
    expect(listClass(panel)).toBe("messages-list");
  });

  it("follows a new list, an empty list and undefined without a reload", async () => {
    const panel = await mountWith([{ label: "A" }, { label: "B" }]);
    const next = [{ label: "Only" }];
    panel.suggestions = next;
    await panel.updateComplete;
    expect(labels(panel)).toEqual(["Only"]);

    const update = vi.spyOn(panel, "requestUpdate");
    panel.suggestions = next;
    expect(update).not.toHaveBeenCalled();

    panel.suggestions = [];
    await panel.updateComplete;
    expect(panel.querySelector(".suggestions")).toBeNull();
    expect(listClass(panel)).toBe("messages-list");

    panel.suggestions = [{ label: "Again" }];
    await panel.updateComplete;
    expect(labels(panel)).toEqual(["Again"]);

    panel.suggestions = undefined;
    await panel.updateComplete;
    expect(panel.querySelector(".suggestions")).toBeNull();
  });

  it("shows the buttons again in a new session", async () => {
    setMockScript([{ text: "ok", finishReason: "stop" }]);
    const panel = await mountWith(THREE);
    await clickAndReadUserText(panel);
    expect(panel.querySelector(".suggestions")).toBeNull();

    await panel.createSession();
    await vi.waitFor(() => expect(buttons(panel)).toHaveLength(3));
    expect(panel.querySelector(".messages-list")!.classList.contains("has-suggestions")).toBe(true);
  });

  it("hides the buttons while a turn is running", async () => {
    setMockScript([{ text: "late", finishReason: "stop", delayMs: 60_000 }]);
    const panel = await mountWith(THREE);
    const sending = panel.send("hi");
    await vi.waitFor(() => expect(panel.running).toBe(true));
    await panel.updateComplete;
    expect(panel.querySelector(".suggestions")).toBeNull();
    panel.stop();
    await sending.catch(() => undefined);
  });

  it("looks the same as before when the host sets no suggestions", async () => {
    const panel = await mountWith(undefined);
    expect(panel.querySelector(".suggestions")).toBeNull();
    expect(listClass(panel)).toBe("messages-list");
    expect(panel.querySelector(".has-suggestions")).toBeNull();
  });

  it("gives each suggestion a focusable native button", async () => {
    const panel = await mountWith([{ label: "A" }]);
    const btn = panel.querySelector<HTMLButtonElement>(".suggestion button")!;
    expect(btn.tagName).toBe("BUTTON");
    expect(btn.disabled).toBe(false);
    btn.focus();
    expect(document.activeElement).toBe(btn);
  });
});

describe("AgentChatPanel — prompt suggestions hide while the input box is in use", () => {
  afterEach(() => {
    document.body.innerHTML = "";
    vi.restoreAllMocks();
  });

  const textarea = (p: AgentChatPanel) =>
    p.querySelector("#input")!.querySelector("textarea") as HTMLTextAreaElement;
  const typeValue = (p: AgentChatPanel, value: string) => {
    const ta = textarea(p);
    ta.value = value;
    ta.dispatchEvent(new Event("input", { bubbles: true }));
  };

  /** A host provider whose state the test sets, and which notifies the panel. */
  function stubProvider(withAttr = true) {
    const listeners = new Set<() => void>();
    const root = document.createElement("div");
    if (withAttr) root.setAttribute("data-attachment-slot", "stub");
    const body = document.createElement("div");
    root.append(body);
    const s = { pending: false, active: false };
    const provider = {
      id: "stub", label: "Stub", icon: "add",
      pick: () => undefined,
      hasPending: () => s.pending,
      onUserPrompt: () => undefined,
      view: () => (s.active ? { active: true } : {}),
      slot: () => root,
      subscribe: (l: () => void) => { listeners.add(l); return () => listeners.delete(l); },
    };
    const notify = () => { for (const l of listeners) l(); };
    return { provider, s, body, notify };
  }

  const mountWithStub = (stub = stubProvider()) =>
    mountRealPanel((p) => {
      p.suggestions = THREE;
      p.attachmentProviders = [stub.provider];
    }).then((panel) => ({ panel, stub }));

  it("one character hides them in the same task; deleting it shows them again", async () => {
    const panel = await mountWith(THREE);
    const spy = vi.spyOn(panel, "requestUpdate");
    typeValue(panel, "a");
    expect(spy).toHaveBeenCalledTimes(1);
    await panel.updateComplete;
    expect(panel.querySelector(".suggestions")).toBeNull();
    expect(panel.querySelector(".messages-list")!.classList.contains("has-suggestions")).toBe(false);

    typeValue(panel, "");
    await panel.updateComplete;
    expect(labels(panel)).toEqual(["A", "B", "C"]);
    expect(panel.querySelector(".messages-list")!.classList.contains("has-suggestions")).toBe(true);
  });

  it("a space counts as text", async () => {
    const panel = await mountWith(THREE);
    typeValue(panel, " ");
    await panel.updateComplete;
    expect(panel.querySelector(".suggestions")).toBeNull();
  });

  it("five pasted lines hide them", async () => {
    const panel = await mountWith(THREE);
    typeValue(panel, "l1\nl2\nl3\nl4\nl5");
    await panel.updateComplete;
    expect(panel.querySelector(".suggestions")).toBeNull();

    typeValue(panel, "");
    await panel.updateComplete;
    expect(buttons(panel)).toHaveLength(3);
  });

  it("pending data hides them", async () => {
    const { panel, stub } = await mountWithStub();
    stub.s.pending = true;
    stub.notify();
    await panel.updateComplete;
    expect(panel.querySelector(".suggestions")).toBeNull();

    stub.s.pending = false;
    stub.notify();
    await panel.updateComplete;
    expect(buttons(panel)).toHaveLength(3);
  });

  it("an active provider hides them (dictation, Live)", async () => {
    const { panel, stub } = await mountWithStub();
    stub.s.active = true;
    stub.notify();
    await panel.updateComplete;
    expect(panel.querySelector(".suggestions")).toBeNull();

    stub.s.active = false;
    stub.notify();
    await panel.updateComplete;
    expect(buttons(panel)).toHaveLength(3);
  });

  it("a slot that shows content hides them until it is cleared (a dictation error)", async () => {
    const { panel, stub } = await mountWithStub();
    stub.body.textContent = "Microphone blocked";
    stub.notify();
    await panel.updateComplete;
    expect(panel.querySelector(".suggestions")).toBeNull();

    stub.body.textContent = "";
    stub.notify();
    await panel.updateComplete;
    expect(buttons(panel)).toHaveLength(3);
  });

  it("a slot root without data-attachment-slot does not hide them", async () => {
    const { panel, stub } = await mountWithStub(stubProvider(false));
    expect(buttons(panel)).toHaveLength(3);

    stub.s.active = true;
    stub.notify();
    await panel.updateComplete;
    expect(panel.querySelector(".suggestions")).toBeNull();
  });

  it("the composerText setter follows the rule", async () => {
    const panel = await mountWith(THREE);
    panel.composerText = "x";
    await panel.updateComplete;
    expect(panel.querySelector(".suggestions")).toBeNull();

    panel.composerText = "";
    await panel.updateComplete;
    expect(buttons(panel)).toHaveLength(3);
  });

  it("the slash menu: hidden from the first slash, back when the box is empty", async () => {
    const panel = await mountWith(THREE);
    typeValue(panel, "/");
    await panel.updateComplete;
    expect(panel.querySelector(".suggestions")).toBeNull();
    expect(panel.querySelector(".wa-slash-menu")!.hasAttribute("hidden")).toBe(false);

    typeValue(panel, "");
    await panel.updateComplete;
    expect(buttons(panel)).toHaveLength(3);
    expect(panel.querySelector(".wa-slash-menu")!.hasAttribute("hidden")).toBe(true);
  });

  it("focus on a hidden suggestion is not moved", async () => {
    const { panel, stub } = await mountWithStub();
    const btn = panel.querySelector<HTMLButtonElement>(".suggestion button")!;
    btn.focus();
    const focus = vi.spyOn(HTMLElement.prototype, "focus");
    stub.s.active = true;
    stub.notify();
    await panel.updateComplete;
    expect(panel.querySelector(".suggestions")).toBeNull();
    expect(focus).not.toHaveBeenCalled();
    expect(document.activeElement).not.toBe(textarea(panel));
  });

  it("the empty flag follows what was rendered (edited queued message)", async () => {
    setMockScript([{ text: "late", finishReason: "stop", delayMs: 60_000 }]);
    const panel = await mountWith(THREE);
    const sending = panel.send("hi");
    await vi.waitFor(() => expect(panel.running).toBe(true));
    await panel.send("queued");
    (panel as unknown as { _handleEditQueued(): void })._handleEditQueued();
    await panel.updateComplete;
    expect(panel.composerText).toBe("queued");
    const spy = vi.spyOn(panel, "requestUpdate");
    typeValue(panel, "");
    expect(spy).toHaveBeenCalled();
    panel.stop();
    await sending.catch(() => undefined);
  });
});
