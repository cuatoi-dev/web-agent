import { describe, it, expect, beforeEach, afterEach } from "vitest";
import { AgentMessageView } from "../../src/chat-ui/message-view.js";

if (!customElements.get("agent-message-view")) {
  customElements.define("agent-message-view", AgentMessageView);
}

describe("AgentMessageView Lit-1 render compatibility", () => {
  let element: AgentMessageView;

  beforeEach(() => {
    element = document.createElement("agent-message-view");
    document.body.appendChild(element);
  });

  afterEach(() => {
    element.remove();
  });

  it("renders a markdown text part and a block part under Lit-1 environment", async () => {
    element.parts = [
      { kind: "text", text: "**prose text** with _formatting_" },
      {
        kind: "block",
        block: {
          type: "buttons",
          options: [{ label: "Action Button", prompt: "action" }]
        }
      }
    ];

    await element.updateComplete;

    const textEl = element.querySelector('[data-part-idx="0"]');
    expect(textEl).not.toBeNull();
    expect(textEl!.classList.contains("content")).toBe(true);
    expect(textEl!.innerHTML).toContain("<strong>prose text</strong>");
    expect(textEl!.innerHTML).toContain("<em>formatting</em>");

    const blockEl = element.querySelector('[data-part-idx="1"]');
    expect(blockEl).not.toBeNull();
    expect(blockEl!.classList.contains("blocks-container")).toBe(true);
    expect(blockEl!.children.length).toBeGreaterThan(0);

    const buttonEl = blockEl!.querySelector("button");
    expect(buttonEl).not.toBeNull();
    expect(buttonEl!.textContent).toContain("Action Button");
  });

  it("replaces a text part's HTML when the text changes, and shows no directive source as text", async () => {
    element.parts = [{ kind: "text", text: "**first**" }];
    await element.updateComplete;
    element.parts = [{ kind: "text", text: "_second_" }];
    await element.updateComplete;

    const textEl = element.querySelector('[data-part-idx="0"]')!;
    expect(textEl.innerHTML).toContain("<em>second</em>");
    expect(textEl.innerHTML).not.toContain("first");
    expect(element.textContent).not.toMatch(/=>|function/);
  });
});
