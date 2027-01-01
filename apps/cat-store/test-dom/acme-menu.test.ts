import { afterEach, describe, expect, it, vi } from "vitest";
import { defineUiElements } from "../src/acme-registry";
import type { AcmeMenu } from "../src/acme-fields";
import type { MdMenuInternal, MdMenuItemInternal } from "../src/acme-fields.types";

if (typeof HTMLElement !== "undefined") {
  const originalAttachInternals = Object.getOwnPropertyDescriptor(HTMLElement.prototype, "attachInternals")
    ?.value as ((this: HTMLElement) => ElementInternals) | undefined;
  HTMLElement.prototype.attachInternals = function (this: HTMLElement) {
    const internals: Record<string, unknown> = originalAttachInternals
      ? (originalAttachInternals.call(this) as unknown as Record<string, unknown>)
      : {};
    for (const m of ["setFormValue", "setValidity", "checkValidity", "reportValidity"]) {
      if (!(m in internals)) {
        internals[m] = () => {};
      }
    }
    if (!internals.states) internals.states = new Set();
    if (!internals.validity) internals.validity = { valid: true };
    return internals as unknown as ElementInternals;
  };
}

defineUiElements();

async function mountMenu(items: AcmeMenu["items"], focusOnOpen: boolean) {
  const anchor = document.createElement("button");
  anchor.id = "anc";
  const el = document.createElement("wa-menu") as AcmeMenu;
  el.setAttribute("anchor-id", "anc");
  el.focusOnOpen = focusOnOpen;
  el.items = items;
  document.body.append(anchor, el);
  const md = el.firstElementChild as MdMenuInternal;
  const rows = Array.from(md.children) as MdMenuItemInternal[];
  for (const row of rows) await row.updateComplete;
  return { el, md, rows };
}
const li = (row: HTMLElement) => row.shadowRoot!.querySelector("li")!;

describe("AcmeMenu choices (cat-store)", () => {
  afterEach(() => { document.body.replaceChildren(); vi.restoreAllMocks(); });

  it("shows the state and the badge of a choice", async () => {
    const { rows } = await mountMenu([
      { id: "en", label: "English", checked: false },
      { id: "vi", label: "Vietnamese", checked: true, badge: "VI" },
    ], true);
    expect(rows.map((r) => li(r).getAttribute("role"))).toEqual(["menuitemradio", "menuitemradio"]);
    expect(rows.map((r) => li(r).getAttribute("aria-checked"))).toEqual(["false", "true"]);
    expect(rows.map((r) => r.querySelectorAll(".wa-menu-check svg").length)).toEqual([0, 1]);
    expect(rows.map((r) => r.querySelector(".wa-menu-badge")?.textContent)).toEqual([undefined, "VI"]);
  });

  it("draws a row without state and badge as before", async () => {
    const { rows } = await mountMenu([{ id: "a", label: "A" }], false);
    expect(li(rows[0]).getAttribute("role")).toBe("menuitem");
    expect(li(rows[0]).hasAttribute("aria-checked")).toBe(false);
    expect(Array.from(rows[0].children).map((c) => c.getAttribute("slot"))).toEqual(["headline"]);
  });

  it("with focusOnOpen it focuses the checked row after opening and leaves the focus on closing to the panel", async () => {
    const { el, md, rows } = await mountMenu([
      { id: "a", label: "A", checked: false }, { id: "b", label: "B", checked: true },
    ], true);
    expect(md.positioning).toBe("fixed");
    const focus = vi.spyOn(rows[1], "focus");
    el.open = true;
    expect([md.quick, md.skipRestoreFocus, md.defaultFocus]).toEqual([true, true, "none"]);
    md.dispatchEvent(new Event("opened"));
    await rows[1].updateComplete;
    await Promise.resolve();
    expect(focus).toHaveBeenCalled();
    expect(rows.map((r) => r.tabIndex)).toEqual([-1, 0]);
  });

  it("Enter and Space choose in a context menu; Escape does not", async () => {
    const { el, rows } = await mountMenu([{ id: "a", label: "A", checked: false }], true);
    const select = vi.fn();
    el.addEventListener("select", (e) => select((e as CustomEvent<{ id: string }>).detail.id));
    for (const code of ["Enter", "Space", "Escape"]) {
      li(rows[0]).dispatchEvent(new KeyboardEvent("keydown", { code, bubbles: true, composed: true, cancelable: true }));
    }
    expect(select.mock.calls).toEqual([["a"], ["a"]]);
  });

  it("click selects once in a context menu, inside close-menu", async () => {
    const { el, rows } = await mountMenu([{ id: "a", label: "A", checked: false }], true);
    const select = vi.fn();
    el.addEventListener("select", (e) => select((e as CustomEvent<{ id: string }>).detail.id));
    li(rows[0]).click();
    expect(select.mock.calls).toEqual([["a"]]);
  });
});
