import { describe, it, expect } from "vitest";
import { html, render } from "../../src/ui/template.js";
import { roleRow } from "../../src/chat-ui/message-role-row.js";

/** Renders a message list the way the chat panel does: `map` plus `roleRow`. */
function renderList(div: HTMLElement, items: { role: string; text: string }[]) {
  render(html`${items.map((m) => roleRow(m.role, html`<p class="row">${m.text}</p>`))}`, div);
  return [...div.querySelectorAll("p.row")];
}

describe("roleRow under lit-html 1 (lit-html 3: chat-panel.widgets-stable.test.ts)", () => {
  it("builds a new row element when the role at a position changes", () => {
    const div = document.createElement("div");
    const before = renderList(div, [{ role: "user", text: "one" }, { role: "assistant", text: "reply" }]);
    const after = renderList(div, [{ role: "user", text: "two" }, { role: "user", text: "three" }]);
    expect(after[1]).not.toBe(before[1]);
    expect(after[1].textContent).toBe("three");
  });

  it("keeps the row element when the role at a position stays the same", () => {
    const div = document.createElement("div");
    const before = renderList(div, [{ role: "user", text: "one" }, { role: "assistant", text: "reply" }]);
    const after = renderList(div, [{ role: "user", text: "one" }, { role: "assistant", text: "longer reply" }]);
    expect(after[1]).toBe(before[1]);
    expect(after[1].textContent).toBe("longer reply");
  });

  it("uses one wrapper for an unknown role, so a change between unknown roles keeps the row", () => {
    const div = document.createElement("div");
    const before = renderList(div, [{ role: "tool", text: "a" }]);
    const after = renderList(div, [{ role: "system", text: "b" }]);
    expect(after[0]).toBe(before[0]);
  });
});
