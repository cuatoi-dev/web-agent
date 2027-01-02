import type { AttachmentProvider } from "@cuatoi/web-agent-core";
import { ChatPanelElements } from "./chat-panel-elements.js";

const LONG_PRESS_MS = 500;
const LONG_PRESS_MOVE_PX = 10;
/** The mouse rests this long on a button with a range before its menu opens. */
const HOVER_OPEN_MS = 300;
/** The mouse leaves the button and the menu: the hover-opened menu closes this long after. */
const HOVER_CLOSE_MS = 300;
/** Wheel distance, in CSS pixels, of one step of the range. One notch of a mouse wheel is 100. */
const WHEEL_STEP_PX = 100;

/** The context menu of the composer buttons. It opens on right-click, the Menu
 *  key, Shift+F10 or a long press, and uses the same `<wa-menu>` as `choices()`.
 *  The listeners are on the panel, so they also cover a provider's own element.
 *  A button with `contextRange()` also opens it when the mouse rests on it. */
export abstract class ChatPanelContextMenu extends ChatPanelElements {
  /** The touch that can still become a long press. */
  private _touch: { id: number; x: number; y: number; timer: ReturnType<typeof setTimeout> } | null = null;
  /** True after a long press opened the menu: the click of the same touch is ignored. */
  private _ignoreClick = false;

  protected _ensureElements(): void {
    if (!this._elementsCreated) {
      this.addEventListener("contextmenu", this._onContextMenu);
      this.addEventListener("keydown", this._onContextKey, { capture: true });
      this.addEventListener("click", this._onContextClick, { capture: true });
      this.addEventListener("pointerdown", this._onTouchStart, { capture: true });
      this.addEventListener("pointermove", this._onTouchMove);
      this.addEventListener("pointerup", this._cancelTouch);
      this.addEventListener("pointercancel", this._cancelTouch);
      this.addEventListener("touchend", this._onTouchEnd, { passive: false });
      this.addEventListener("pointerover", this._onHoverOver);
      this.addEventListener("pointerout", this._onHoverOut);
      this.addEventListener("wheel", this._onWheel, { passive: false });
    }
    super._ensureElements();
  }

  /** Called when the panel leaves the page. */
  protected _resetContextMenu(): void {
    this._cancelTouch();
    this._ignoreClick = false;
    this._clearHoverWait();
    this._clearHoverClose();
    this._clearWheelSettle();
    this._hoverPressedHost = null;
    if (this._attachMenuFor === null) return;
    this._attachMenuHost = null; // the button is gone: nothing gets the focus
    this._closeAttachMenu();
  }

  /** The provider button that `e` happened on. */
  private _contextTarget(e: Event): { provider: AttachmentProvider; host: HTMLElement } | null {
    for (const node of e.composedPath()) {
      if (node === this) return null;
      // The id prefix is this panel's own. Chips in the chat carry the same attribute.
      if (!(node instanceof HTMLElement) || !node.id.startsWith(`${this._attachAnchorPrefix}-`)) continue;
      const id = node.getAttribute("data-attachment-provider");
      const provider = this._resolveProviders().find((p) => p.id === id);
      return provider ? { provider, host: node } : null;
    }
    return null;
  }

  /** The button of a provider that has anything to show in its context menu. */
  private _hasContextMenu(provider: AttachmentProvider): boolean {
    if (provider.view?.().disabled) return false;
    return (provider.contextChoices?.() ?? []).length > 0 || provider.contextRange !== undefined;
  }

  /** Opens the menu. False: this button has none, and the browser's menu may show.
   *  `hover` true: the mouse rested on the button; the menu takes no focus. */
  private _openContextMenu(provider: AttachmentProvider, host: HTMLElement, hover = false): boolean {
    if (!this._hasContextMenu(provider)) return false;
    const sameMenu = this._attachMenuFor === provider.id;
    // One user action can arrive twice, for example as a key and as `contextmenu`.
    if (sameMenu && !hover && this._attachMenuHost === host) return true;
    if (sameMenu && hover && this._attachMenuHover) return true;
    const choices = provider.contextChoices?.() ?? [];
    if (!sameMenu) this._saveRange();
    this._clearHoverWait();
    this._clearHoverClose();
    this._clearWheelSettle();
    this._closeSlashMenu();
    this._menuOpen = false;
    this._attachMenuFor = provider.id;
    this._attachMenuContext = true;
    this._attachMenuHover = hover;
    this._attachMenuHost = hover ? null : host;
    this._attachMenuItems = choices.map((c) => ({ id: c.id, label: c.label, badge: c.badge, checked: c.checked }));
    this._attachMenuRange = this._rangeSpecOf(provider);
    this.requestUpdate();
    return true;
  }

  /** Opens the menu of a button the mouse rests on. Nothing while another menu is open. */
  private _openByHover(provider: AttachmentProvider, host: HTMLElement): void {
    if (this._attachMenuFor !== null) return;
    this._openContextMenu(provider, host, true);
  }

  /** Where the mouse pointer is: on a provider button, on the open menu, or elsewhere. */
  private _hoverWhere(e: PointerEvent):
    | { kind: "button"; provider: AttachmentProvider; host: HTMLElement }
    | { kind: "menu" }
    | { kind: "other" } {
    const target = this._contextTarget(e);
    if (target) return { kind: "button", ...target };
    const path = e.composedPath();
    const inMenu = path.some(
      (n) => n instanceof Element && (n.classList.contains("wa-attach-menu") || n.classList.contains("wa-attach-range")),
    );
    return inMenu ? { kind: "menu" } : { kind: "other" };
  }

  private readonly _onHoverOver = (e: PointerEvent): void => {
    if (e.pointerType !== "mouse") return;
    this._hoverAt(this._hoverWhere(e));
  };

  private readonly _onHoverOut = (e: PointerEvent): void => {
    if (e.pointerType !== "mouse") return;
    // `pointerout` comes before the `pointerover` of the next element: only leaving the panel counts here.
    const next = e.relatedTarget;
    if (next instanceof Node && this.contains(next)) return;
    this._hoverAt({ kind: "other" });
  };

  private _hoverAt(where:
    | { kind: "button"; provider: AttachmentProvider; host: HTMLElement }
    | { kind: "menu" }
    | { kind: "other" }): void {
    // The mark of a press lasts until the pointer leaves that button.
    if (where.kind !== "button" || where.host !== this._hoverPressedHost) this._hoverPressedHost = null;
    if (where.kind === "button") {
      const { provider, host } = where;
      // The button of the open menu: the menu stays, whatever opened it.
      if (this._attachMenuFor === provider.id) {
        this._clearHoverClose();
        this._clearHoverWait();
        return;
      }
      // A menu opened by a press, a right-click or the keyboard is not closed by the mouse moving.
      if (this._attachMenuFor !== null && !this._attachMenuHover) return;
      if (provider.contextRange === undefined || provider.view?.().disabled) {
        this._leaveHover();
        return;
      }
      // Another button's hover menu closes at once; this button waits its 300 ms.
      if (this._attachMenuHover) this._closeAttachMenu();
      // A pressed button does not open by hover: a press did what the user wanted.
      if (this._hoverPressedHost === host) return;
      if (this._hoverWaitHost === host) return;
      this._clearHoverWait();
      this._hoverWaitHost = host;
      this._hoverWaitTimer = setTimeout(() => {
        this._hoverWaitTimer = null;
        this._hoverWaitHost = null;
        this._openByHover(provider, host);
      }, HOVER_OPEN_MS);
      return;
    }
    if (where.kind === "menu") {
      this._clearHoverClose();
      this._clearHoverWait();
      return;
    }
    this._leaveHover();
  }

  /** The pointer is neither on a hover button nor on the menu. */
  private _leaveHover(): void {
    this._clearHoverWait();
    if (!this._attachMenuHover || this._attachMenuFor === null) return;
    if (this._hoverCloseTimer !== null) return;
    this._hoverCloseTimer = setTimeout(() => {
      this._hoverCloseTimer = null;
      if (this._attachMenuHover) this._closeAttachMenu();
    }, HOVER_CLOSE_MS);
  }

  private readonly _onContextMenu = (e: MouseEvent): void => {
    const inOpenMenu = this._attachMenuFor !== null
      && e.composedPath().some((n) => n instanceof Element && n.classList.contains("wa-attach-menu"));
    if (inOpenMenu) {
      // The Menu key opened the menu and moved the focus before this event came.
      e.preventDefault();
      return;
    }
    const target = this._contextTarget(e);
    if (!target || !this._openContextMenu(target.provider, target.host)) return;
    e.preventDefault();
    if (this._touch === null) return;
    this._cancelTouch(); // the browser's own long press came first
    this._ignoreClick = true;
  };

  private readonly _onContextKey = (e: KeyboardEvent): void => {
    this._ignoreClick = false;
    if (e.key !== "ContextMenu" && !(e.key === "F10" && e.shiftKey)) return;
    const target = this._contextTarget(e);
    if (target && this._openContextMenu(target.provider, target.host)) e.preventDefault();
  };

  private readonly _onContextClick = (e: MouseEvent): void => {
    if (!this._contextTarget(e)) return;
    if (this._ignoreClick) {
      this._ignoreClick = false;
      e.preventDefault();
      e.stopImmediatePropagation();
      return;
    }
    // A normal click closes an open context menu (hover, right-click, key, long press),
    // then does what the button does. A choices() menu closes in _onProviderPress.
    if (this._attachMenuContext) this._closeAttachMenu();
  };

  /** The wheel over the button or the menu of an open range changes it; elsewhere it scrolls as before. */
  private readonly _onWheel = (e: WheelEvent): void => {
    const range = this._attachMenuRange;
    if (this._attachMenuFor === null || range === null) return;
    const onButton = this._contextTarget(e)?.provider.id === this._attachMenuFor;
    const path = e.composedPath();
    const onMenu = path.some(
      (n) => n instanceof Element && (n.classList.contains("wa-attach-menu") || n.classList.contains("wa-attach-range")),
    );
    if (!onButton && !onMenu) return;
    e.preventDefault();
    e.stopPropagation();
    const unit = e.deltaMode === 1 ? 16 : e.deltaMode === 2 ? this.clientHeight || window.innerHeight : 1;
    this._wheelAcc += -e.deltaY * unit; // wheel up is louder
    const steps = Math.trunc(this._wheelAcc / WHEEL_STEP_PX);
    if (steps === 0) return;
    this._wheelAcc -= steps * WHEEL_STEP_PX;
    const next = Math.min(range.max, Math.max(range.min, range.value + steps * range.step));
    if (next === range.value) return;
    this._setRangeValue(next, false);
    this._setWheelSettle();
  };

  private readonly _onTouchStart = (e: PointerEvent): void => {
    this._ignoreClick = false;
    this._cancelTouch();
    if (e.pointerType === "mouse" && e.button === 0) {
      // A press on a range button cancels the open wait; later pointerover events do not start it again.
      const pressed = this._contextTarget(e);
      if (pressed && pressed.provider.contextRange !== undefined) {
        this._clearHoverWait();
        this._hoverPressedHost = pressed.host;
      }
    }
    if (e.pointerType !== "touch" || !e.isPrimary) return;
    const target = this._contextTarget(e);
    if (!target) return;
    const timer = setTimeout(() => {
      this._touch = null;
      if (this._openContextMenu(target.provider, target.host)) this._ignoreClick = true;
    }, LONG_PRESS_MS);
    this._touch = { id: e.pointerId, x: e.clientX, y: e.clientY, timer };
  };

  private readonly _onTouchMove = (e: PointerEvent): void => {
    const touch = this._touch;
    if (!touch || e.pointerId !== touch.id) return;
    if (Math.hypot(e.clientX - touch.x, e.clientY - touch.y) > LONG_PRESS_MOVE_PX) this._cancelTouch();
  };

  /** Without this, the mouse events after the touch would move the focus out of the menu. */
  private readonly _onTouchEnd = (e: TouchEvent): void => {
    if (this._ignoreClick && e.cancelable) e.preventDefault();
  };

  private readonly _cancelTouch = (): void => {
    if (this._touch) clearTimeout(this._touch.timer);
    this._touch = null;
  };
}
