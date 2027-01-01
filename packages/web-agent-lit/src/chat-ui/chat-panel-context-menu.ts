import type { AttachmentProvider } from "@cuatoi/web-agent-core";
import { ChatPanelElements } from "./chat-panel-elements.js";

const LONG_PRESS_MS = 500;
const LONG_PRESS_MOVE_PX = 10;

/** The context menu of the composer buttons. It opens on right-click, the Menu
 *  key, Shift+F10 or a long press, and uses the same `<wa-menu>` as `choices()`.
 *  The listeners are on the panel, so they also cover a provider's own element. */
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
    }
    super._ensureElements();
  }

  /** Called when the panel leaves the page. */
  protected _resetContextMenu(): void {
    this._cancelTouch();
    this._ignoreClick = false;
    if (this._attachMenuHost === null) return;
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

  /** Opens the menu. False: this button has none, and the browser's menu may show. */
  private _openContextMenu(provider: AttachmentProvider, host: HTMLElement): boolean {
    // One user action can arrive twice, for example as a key and as `contextmenu`.
    if (this._attachMenuHost === host) return true;
    if (provider.view?.().disabled) return false;
    const choices = provider.contextChoices?.() ?? [];
    if (choices.length === 0) return false;
    this._closeSlashMenu();
    this._menuOpen = false;
    this._attachMenuFor = provider.id;
    this._attachMenuHost = host;
    this._attachMenuItems = choices.map((c) => ({ id: c.id, label: c.label, badge: c.badge, checked: c.checked }));
    this.requestUpdate();
    return true;
  }

  private readonly _onContextMenu = (e: MouseEvent): void => {
    const inOpenMenu = this._attachMenuHost !== null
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
    // A normal click closes the context menu, then does what the button does.
    if (this._attachMenuHost !== null) this._closeAttachMenu();
  };

  private readonly _onTouchStart = (e: PointerEvent): void => {
    this._ignoreClick = false;
    this._cancelTouch();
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
