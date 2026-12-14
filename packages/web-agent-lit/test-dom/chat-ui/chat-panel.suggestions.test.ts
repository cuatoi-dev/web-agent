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
