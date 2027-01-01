import { afterEach, describe, expect, it } from "vitest";
import { defineUiElements } from "../../src/ui/registry.js";

defineUiElements();

describe("wa-menu rows", () => {
  afterEach(() => { document.body.innerHTML = ""; });

  it("take the font of the theme, with and without a check column or badge", async () => {
    const menu = document.createElement("wa-menu") as HTMLElement & { items: unknown[]; updateComplete?: Promise<unknown> };
    document.body.appendChild(menu);
    menu.items = [
      { id: "a", label: "Plain" },
      { id: "b", label: "Checked", checked: true, badge: "EN" },
    ];
    await menu.updateComplete;
    const rows = [...menu.querySelectorAll<HTMLButtonElement>("button.wa-menu-item")];
    expect(rows).toHaveLength(2);
    for (const row of rows) expect(row.style.fontFamily).toContain("--wa-font-family");
  });
});
