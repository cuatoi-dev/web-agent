import { iconNode } from "./icon-svgs.js";
import { createRangeColumn, syncRangeColumn, wireRangeColumn } from "./wa-range-column.js";
import type { WaRangeColumn, WaRangeSpec } from "./types.js";
import { WaElement } from "./wa-element-base.js";
import type { WaMenuItem } from "./types.js";

export class WaMenu extends WaElement {
  private _open = false;
  private _items: WaMenuItem[] = [];
  private _attached = false;
  private _list: HTMLUListElement | null = null;

  /** Opening moves the focus to the checked row, or to the first one. */
  focusOnOpen = false;
  /** True while the menu is open without taking the focus (opened by hover). */
  passive = false;
  private _range: WaRangeSpec | null = null;
  private _column: WaRangeColumn | null = null;

  /** A range column beside the rows. Null removes it. */
  get range(): WaRangeSpec | null { return this._range; }
  set range(v: WaRangeSpec | null) {
    this._range = v;
    if (v !== null) {
      if (!this._column) {
        this._column = createRangeColumn();
        wireRangeColumn(this._column, (type, detail) => this.fire(type, detail));
      }
      syncRangeColumn(this._column, v);
      if (this._list && this._column.el.parentElement !== this._inner) {
        this._inner!.insertBefore(this._column.el, this._inner!.firstChild);
      }
    } else if (this._column) {
      this._column.el.remove();
    }
    this.syncRangeRows();
    if (this._inner) this.sync();
  }

  get open(): boolean { return this._open; }
  set open(v: boolean) {
    const wasOpen = this._open;
    this._open = !!v;
    if (this.isConnected) {
      if (this._open) this.attach(); else this.detach();
    }
    if (this._inner) this.sync();
    if (this._open && !wasOpen) this.focusChoice();
  }
  get items(): WaMenuItem[] { return this._items; }
  set items(v: WaMenuItem[]) {
    if (v === this._items) return;
    this._items = v;
    this.syncRangeRows();
    if (!this._list) return;
    this.renderItems();
    if (!this._open) return;
    // The open menu moved to another button: place it there.
    requestAnimationFrame(this._position);
    this.focusChoice();
  }
  connectedCallback(): void {
    super.connectedCallback();
    if (this._open) this.attach();
  }
  disconnectedCallback(): void { this.detach(); }

  protected build(): HTMLElement {
    const menuEl = document.createElement("div");
    menuEl.className = "wa-menu-container";
    menuEl.setAttribute("role", "menu");
    menuEl.style.position = "fixed";
    menuEl.style.backgroundColor = "var(--wa-dropdown-background-color, #ffffff)";
    menuEl.style.color = "var(--wa-dropdown-item-text-color, #000000)";
    menuEl.style.border = "1px solid var(--wa-dropdown-border-color, #ccc)";
    menuEl.style.borderRadius = "8px";
    menuEl.style.boxShadow = "var(--wa-dropdown-elevation, 0 4px 12px rgba(0, 0, 0, 0.15))";
    menuEl.style.padding = "4px 0";
    menuEl.style.zIndex = "9999";
    menuEl.style.minWidth = "120px";
    const list = document.createElement("ul");
    list.style.listStyle = "none";
    list.style.margin = "0";
    list.style.padding = "0";
    menuEl.append(list);
    if (this._column) menuEl.insertBefore(this._column.el, list);
    this._list = list;
    this.renderItems();
    return menuEl;
  }
  protected sync(): void {
    this.styleRange();
    this._inner!.style.display = this._open ? (this._range ? "flex" : "block") : "none";
  }

  /** The separator line between the column and the rows shows only when both are there. */
  private syncRangeRows(): void {
    this.toggleAttribute("data-range", this._range !== null);
    this.toggleAttribute("data-range-rows", this._range !== null && this._items.length > 0);
  }

  /** The range column sits beside the rows with no gap: the container gives up its own padding. */
  private styleRange(): void {
    if (!this._inner) return;
    this._inner.style.padding = this._range ? "0" : "4px 0";
    this._inner.style.minWidth = this._range ? "0" : "120px";
    this.toggleAttribute("data-range-rows", this._range !== null && this._items.length > 0);
  }

  private buttons(): HTMLButtonElement[] {
    return Array.from(this._list?.querySelectorAll<HTMLButtonElement>("button:not(:disabled)") ?? []);
  }
  private focusChoice(): void {
    if (!this.focusOnOpen) return;
    const buttons = this.buttons();
    const target = buttons.find((b) => b.getAttribute("aria-checked") === "true") ?? buttons[0];
    // The menu is placed in the next frame, so the page must not scroll to it now.
    target?.focus({ preventScroll: true });
  }

  private renderItems(): void {
    // One row with a state gives every row the check column, so the labels line up.
    const hasChecks = this._items.some((item) => item.checked !== undefined);
    const lis = this._items.map((item) => {
      const li = document.createElement("li");
      const btn = document.createElement("button");
      btn.type = "button";
      btn.setAttribute("role", item.checked === undefined ? "menuitem" : "menuitemradio");
      if (item.checked !== undefined) btn.setAttribute("aria-checked", String(item.checked));
      btn.className = "flat wa-menu-item";
      if (hasChecks) {
        const check = document.createElement("span");
        check.className = "wa-icon wa-menu-check";
        check.setAttribute("aria-hidden", "true");
        if (item.checked) check.append(iconNode("check"));
        btn.append(check);
      }
      if (item.icon) {
        const template = document.createElement("template");
        template.innerHTML = item.icon;
        const svg = template.content.querySelector("svg");
        if (svg) {
          const icon = document.createElement("span");
          icon.className = "wa-icon wa-menu-icon";
          icon.setAttribute("aria-hidden", "true");
          icon.append(svg);
          btn.append(icon);
        }
      }
      btn.append(document.createTextNode(item.label));
      if (item.badge) {
        const badge = document.createElement("span");
        badge.className = "wa-menu-badge";
        badge.setAttribute("aria-hidden", "true");
        badge.textContent = item.badge;
        btn.append(badge);
      }
      btn.disabled = !!item.disabled;
      btn.style.display = hasChecks || item.badge ? "flex" : "block";
      btn.style.width = "100%";
      btn.style.fontFamily = "var(--wa-font-family, inherit)"; // a button has its own font; take the theme's
      btn.style.textAlign = "left";
      btn.style.padding = "8px 16px";
      btn.style.border = "none";
      btn.style.color = "inherit";
      btn.style.cursor = item.disabled ? "default" : "pointer";
      if (!item.disabled) btn.addEventListener("click", () => this.fire("select", { id: item.id }));
      li.append(btn);
      return li;
    });
    this._list!.replaceChildren(...lis);
  }
  private attach(): void {
    if (this._attached) return;
    this._attached = true;
    document.addEventListener("pointerdown", this._onOutside, { capture: true });
    document.addEventListener("keydown", this._onKey, { capture: true });
    window.addEventListener("scroll", this._position, { capture: true, passive: true });
    window.addEventListener("resize", this._position, { passive: true });
    requestAnimationFrame(this._position);
  }
  private detach(): void {
    if (!this._attached) return;
    document.removeEventListener("pointerdown", this._onOutside, { capture: true });
    document.removeEventListener("keydown", this._onKey, { capture: true });
    window.removeEventListener("scroll", this._position, { capture: true });
    window.removeEventListener("resize", this._position);
    this._attached = false;
  }
  private readonly _onOutside = (e: Event): void => {
    const path = e.composedPath();
    const anchor = this.anchor();
    if (path.includes(this) || (anchor !== null && path.includes(anchor))) return;
    this.fire("request-close");
  };
  private readonly _onKey = (e: KeyboardEvent): void => {
    if (e.key === "Escape") { this.fire("request-close"); return; }
    if (!["ArrowDown", "ArrowUp", "Home", "End"].includes(e.key)) return;
    const buttons = this.buttons();
    const active = (this.getRootNode() as Document | ShadowRoot).activeElement;
    const at = buttons.findIndex((b) => b === active);
    if (at === -1) return; // the focus is not in this menu
    e.preventDefault();
    const last = buttons.length - 1;
    const next =
      e.key === "Home" ? 0
      : e.key === "End" ? last
      : e.key === "ArrowDown" ? (at === last ? 0 : at + 1)
      : at === 0 ? last : at - 1;
    buttons[next].focus();
  };
  private readonly _position = (): void => {
    if (!this._inner || !this._open) return;
    const anchor = this.anchor();
    if (!anchor) return;
    const rect = anchor.getBoundingClientRect();
    const width = this._inner.getBoundingClientRect().width;
    const height = this._inner.getBoundingClientRect().height;
    let top = rect.bottom;
    let left = rect.left;
    const vw = window.innerWidth || document.documentElement.clientWidth;
    const vh = window.innerHeight || document.documentElement.clientHeight;
    if (left + width > vw) left = rect.right - width;
    if (left < 4) left = 4;
    if (top + height > vh) top = rect.top - height;
    if (top < 4) top = 4;
    this._inner.style.top = `${top}px`;
    this._inner.style.left = `${left}px`;
  };
  private anchor(): HTMLElement | null {
    const id = this.getAttribute("anchor-id");
    if (!id) return null;
    // Several panels can sit in one document with the same anchor id. The
    // anchor shares the menu's parent, so look there before the whole root.
    const sibling = Array.from(this.parentElement?.children ?? []).find((el) => el.id === id);
    if (sibling instanceof HTMLElement) return sibling;
    const root = this.getRootNode() as Document | ShadowRoot;
    return root.getElementById?.(id) ?? document.getElementById(id);
  }
}
