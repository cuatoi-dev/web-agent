import { REGISTRY_STYLES } from "../ui/registry-styles.js";
import { html } from "../ui/template.js";
import type { WaMenuItem, WaSelectDetail } from "../ui/types.js";
import {
  type AttachmentProvider,
  type ComposerApi,
  type SessionPreferences,
  imageAttachmentProvider,
} from "@cuatoi/web-agent-core";
import { ChatPanelState } from "./chat-panel-state.js";

import type { WaRangeSpec } from "../ui/types.js";
import { slotShowsContent } from "./prompt-suggestions.js";

/** The panel-level plumbing every render depends on: the registry stylesheet
 *  and the slash menu (both plain elements, kept across renders), plus the
 *  attachment-provider and composer state that keeps the template-bound
 *  `<wa-*>` widgets correct. Moved verbatim out of chat-panel.ts. */
export abstract class ChatPanelElements extends ChatPanelState {

  protected _ensureElements() {
    if (this._elementsCreated) return;
    this._elementsCreated = true;

    this._registryStyleEl = document.createElement("style");
    this._registryStyleEl.setAttribute("data-wa-styles", "registry");
    this._registryStyleEl.textContent = REGISTRY_STYLES;

    // The "/" menu, built once. The anchor is a zero-height block
    // rendered above `.composer` inside `.input-area`; the menu is absolutely
    // positioned against it with `bottom: 100%`, so it sits directly above the
    // composer and is clipped by `agent-chat-panel { overflow: hidden }`
    // (chat-panel-shell-css.ts:23) rather than escaping the panel the way a
    // `position: fixed` popup would.
    this._slashAnchorEl = document.createElement("div");
    this._slashAnchorEl.className = "wa-slash-anchor";
    this._slashMenuEl = document.createElement("div");
    this._slashMenuEl.className = "wa-slash-menu";
    this._slashMenuEl.id = "wa-slash-listbox";
    this._slashMenuEl.setAttribute("role", "listbox");
    this._slashMenuEl.setAttribute("aria-label", "Commands");
    this._slashMenuEl.hidden = true;
    // Keep focus in the composer when a row is clicked: mousedown would blur
    // the textarea first, firing `focusout`.
    this._slashMenuEl.addEventListener("mousedown", (e) => e.preventDefault());
    this._slashAnchorEl.appendChild(this._slashMenuEl);

    this._syncAttachmentProviders();
  }

  /** The providers this panel OWNS: the built-in image provider (when enabled)
   *  followed by the host's `attachmentProviders`. This — and only this — is
   *  what `buildSessionConfig()` sends to core. It must never include a
   *  provider read back from the session, or removing a provider becomes
   *  impossible: the panel would keep re-seeding the session with the list it
   *  previously resolved from that same session. Returns a fresh array on
   *  every call, and is never cached, so a removal takes effect at once. */
  protected _ownProviders(): AttachmentProvider[] {
    const list: AttachmentProvider[] = [];
    if (this._imageInput !== false) {
      this._imageProvider ??= imageAttachmentProvider({
        limits: () => this._images,
        onNotify: (msg, type) => this._showToast(msg, type),
      });
      list.push(this._imageProvider);
    }
    list.push(...(this._attachmentProviders ?? []));
    return list;
  }

  /** Registry contents for RENDERING: this panel's own providers, then the
   *  providers a `toolProviders` entry (e.g. domTools()'s picker) registered on
   *  the SESSION — core only learns of those once they load
   *  asynchronously, so they reach this seam via
   *  `session.getAttachmentProviders()` rather than the `attachmentProviders`
   *  property. Deduped by id, so an own provider that shares an id with a
   *  session one still yields a single icon. */
  protected _resolveProviders(): AttachmentProvider[] {
    if (this._resolvedProviders) return this._resolvedProviders;
    const list = this._ownProviders();
    const seen = new Set(list.map((p) => p.id));
    for (const p of this._session?.getAttachmentProviders?.() ?? []) {
      if (seen.has(p.id)) continue;
      seen.add(p.id);
      list.push(p);
    }
    this._resolvedProviders = list;
    return list;
  }

  /** Removes an attribute that holds no value. A template cannot leave an
   *  attribute out: `nothing` writes the text "[object Object]" in lit-html 1,
   *  and a directive is not allowed in a package. So the template binds an
   *  empty string, and this pass, called from `updated()`, removes it before
   *  the browser paints. */
  protected _pruneEmptyAttributes(): void {
    const sites: Array<[string, string[]]> = [
      [".composer-controls [data-attachment-provider]", ["data-badge", "data-progress", "title"]],
      [".wa-notice", ["aria-live"]],
      ["wa-menu.wa-attach-menu", ["anchor-id"]],
    ];
    for (const [selector, names] of sites) {
      for (const el of this.querySelectorAll<HTMLElement>(selector)) {
        for (const name of names) if (el.getAttribute(name) === "") el.removeAttribute(name);
      }
    }
  }

  /** Renders one provider's dynamic presentation (`view()`, defaulting every
   *  field to the provider's static `icon`/`label`, not disabled, no
   *  tooltip) as a `<wa-icon-button>` template — the element persists across
   *  renders on its own (lit-html reuses the host node at this template
   *  position), so no cached-element bookkeeping is needed here. When `view()`
   *  returns an `element`, that SAME node is rendered in its place (lit-html
   *  inserts it once and keeps it while `view()` returns the same node), with
   *  the resolved label, tooltip and disabled state applied to its host and
   *  NO binding event handler — the provider owns the element's keyboard and
   *  click behaviour. */
  protected _providerButton(p: AttachmentProvider): unknown {
    const v = p.view?.() ?? {};
    // Whole characters, so a surrogate pair is never cut in half.
    const badge = Array.from(v.badge ?? "").slice(0, 3).join("");
    const name = v.label ?? p.label;
    const label = badge ? `${name}, ${v.badgeLabel ?? badge}` : name;
    const disabled = v.disabled ?? false;
    const tooltip = v.tooltip;
    // 0-100, whole numbers; undefined draws no ring (and leaves the output as it was).
    const progress =
      typeof v.progress === "number" && Number.isFinite(v.progress)
        ? String(Math.round(Math.min(100, Math.max(0, v.progress))))
        : undefined;
    if (v.element) {
      const el = v.element;
      el.id = `${this._attachAnchorPrefix}-${p.id}`;
      el.setAttribute("data-attachment-provider", p.id);
      el.setAttribute("aria-label", label);
      const title = this._attachMenuFor === p.id ? undefined : tooltip;
      if (title !== undefined) el.setAttribute("title", title);
      else el.removeAttribute("title");
      if ("disabled" in el) (el as HTMLButtonElement).disabled = disabled;
      else el.toggleAttribute("disabled", disabled);
      if (progress !== undefined) el.setAttribute("data-progress", progress);
      else el.removeAttribute("data-progress");
      if (badge) el.setAttribute("data-badge", badge);
      else el.removeAttribute("data-badge");
      return html`${el}`;
    }
    const icon = v.icon ?? p.icon;
    // An open menu covers the button: the browser's own tooltip would sit on it.
    const title = this._attachMenuFor === p.id ? "" : (tooltip ?? "");
    return html`<wa-icon-button
      id=${`${this._attachAnchorPrefix}-${p.id}`}
      data-attachment-provider=${p.id}
      data-progress=${progress ?? ""}
      data-badge=${badge}
      .icon=${icon}
      .label=${label}
      .disabled=${disabled}
      title=${title}
      @press=${() => this._onProviderPress(p)}
    ></wa-icon-button>`;
  }

  /** A provider with `choices()` opens a menu; any other provider
   *  is picked at once, exactly as before. A second press closes the menu. */
  protected _onProviderPress(p: AttachmentProvider): void {
    const choices = p.choices?.() ?? [];
    if (choices.length === 0) {
      void p.pick();
      return;
    }
    if (this._attachMenuFor === p.id && !this._attachMenuContext) {
      this._closeAttachMenu();
      return;
    }
    this._saveRange();
    this._clearHoverWait();
    this._clearHoverClose();
    this._clearWheelSettle();
    this._attachMenuFor = p.id;
    this._attachMenuContext = false;
    this._attachMenuHover = false;
    this._attachMenuHost = null;
    this._attachMenuRange = null;
    this._attachMenuItems = choices.map((c) => ({ id: c.id, label: c.label }));
    this.requestUpdate();
  }

  /** Runs inside the menu item's click, so the provider's picker sees the
   *  user's action. */
  protected _onAttachMenuSelect(choiceId: string): void {
    const p = this._resolveProviders().find((x) => x.id === this._attachMenuFor);
    const isContextMenu = this._attachMenuContext;
    this._closeAttachMenu();
    if (!p) return;
    if (isContextMenu) p.pickContext?.(choiceId);
    else void p.pick(choiceId);
  }

  protected _closeAttachMenu(): void {
    this._saveRange();
    this._clearHoverWait();
    this._clearHoverClose();
    this._clearWheelSettle();
    if (this._attachMenuFor === null) return;
    const host = this._attachMenuHost;
    this._attachMenuFor = null;
    this._attachMenuItems = [];
    this._attachMenuHost = null;
    this._attachMenuContext = false;
    this._attachMenuHover = false;
    this._attachMenuRange = null;
    this.requestUpdate();
    if (host) this._focusProviderButton(host);
  }

  /** Puts the focus on a provider's button: on the element itself, or on the
   *  control inside a `<wa-icon-button>`. */
  private _focusProviderButton(host: HTMLElement): void {
    const target = host.tabIndex >= 0
      ? host
      : host.querySelector<HTMLElement>("button, [tabindex]") ?? (host.firstElementChild as HTMLElement | null);
    target?.focus();
    // A click outside closes the menu on `pointerdown`. Its `mousedown` comes
    // after that and takes the focus: to the text box, which is right, or to
    // nothing, which would lose the user's place.
    setTimeout(() => {
      if (document.activeElement === document.body) target?.focus();
    }, 0);
  }

  /** The range column of `p` now, or null. `format` is bound to the object it came from. */
  protected _rangeSpecOf(p: AttachmentProvider): WaRangeSpec | null {
    const r = p.contextRange?.();
    if (!r) return null;
    return {
      label: r.label,
      value: r.value,
      min: r.min,
      max: r.max,
      step: r.step,
      ...(r.icon ? { icon: r.icon } : {}),
      ...(r.format ? { format: (v: number) => r.format!(v) } : {}),
    };
  }

  /** Applies a range value at once and redraws the column; `done` saves it. */
  protected _setRangeValue(value: number, done: boolean): void {
    const range = this._attachMenuRange;
    const provider = this._resolveProviders().find((x) => x.id === this._attachMenuFor);
    const r = provider?.contextRange?.();
    if (!range || !r) return;
    this._attachRangeDirty = !done;
    const stepped = Math.min(range.max, Math.max(range.min, Math.round((value - range.min) / range.step) * range.step + range.min));
    this._attachMenuRange = { ...range, value: stepped };
    r.set(stepped, done);
    const menu = this.querySelector<HTMLElement & { range: WaRangeSpec | null }>("wa-menu.wa-attach-menu");
    if (menu) menu.range = this._attachMenuRange;
  }

  /** Re-reads the open menu's rows and range after its provider notified a change. */
  protected _refreshAttachMenu(provider: AttachmentProvider): void {
    if (this._attachMenuFor !== provider.id) return;
    const choices = provider.contextChoices?.() ?? [];
    const rows = choices.map((c) => ({ id: c.id, label: c.label, badge: c.badge, checked: c.checked }));
    if (rows.length === 0 && provider.contextRange === undefined) {
      this._closeAttachMenu();
      return;
    }
    if (!sameItems(this._attachMenuItems, rows)) this._attachMenuItems = rows;
    const range = this._rangeSpecOf(provider);
    const old = this._attachMenuRange;
    if (range === null ? old !== null : old === null || old.label !== range.label || old.min !== range.min || old.max !== range.max || old.step !== range.step || old.value !== range.value || old.icon !== range.icon) {
      this._attachMenuRange = range;
    }
    this.requestUpdate();
  }

  /** Saves a change that was applied but not yet saved, before its menu goes away. */
  protected _saveRange(): void {
    if (this._attachRangeDirty && this._attachMenuFor !== null && this._attachMenuRange) {
      this._setRangeValue(this._attachMenuRange.value, true);
    }
    this._attachRangeDirty = false;
  }

  protected _setWheelSettle(): void {
    // Only the timer: the part of a wheel movement that is not yet a step stays counted.
    if (this._wheelSettleTimer !== null) clearTimeout(this._wheelSettleTimer);
    this._wheelSettleTimer = setTimeout(() => {
      this._wheelSettleTimer = null;
      this._wheelAcc = 0;
      if (this._attachMenuRange && this._attachMenuFor !== null) this._setRangeValue(this._attachMenuRange.value, true);
    }, 300);
  }

  protected _clearHoverWait(): void {
    if (this._hoverWaitTimer !== null) clearTimeout(this._hoverWaitTimer);
    this._hoverWaitTimer = null;
    this._hoverWaitHost = null;
  }

  protected _clearHoverClose(): void {
    if (this._hoverCloseTimer !== null) clearTimeout(this._hoverCloseTimer);
    this._hoverCloseTimer = null;
  }

  protected _clearWheelSettle(): void {
    if (this._wheelSettleTimer !== null) clearTimeout(this._wheelSettleTimer);
    this._wheelSettleTimer = null;
    this._wheelAcc = 0;
  }

  /** The one choices menu, anchored to the pressed provider's button.
   *  `anchor-id` is bound FIRST: lit commits bindings in template order, and
   *  cat-store's AcmeMenu resolves its anchor in the `open` setter. */
  protected _renderAttachMenu(): unknown {
    // An empty id means no anchor: `<wa-menu>` reads it as none.
    const anchor = this._attachMenuFor === null
      ? ""
      : `${this._attachAnchorPrefix}-${this._attachMenuFor}`;
    return html`<wa-menu
      anchor-id=${anchor}
      class="wa-attach-menu"
      .focusOnOpen=${this._attachMenuHost !== null}
      .passive=${this._attachMenuHover}
      .range=${this._attachMenuRange}
      .items=${this._attachMenuItems}
      .open=${this._attachMenuFor !== null}
      @select=${(e: CustomEvent<WaSelectDetail>) => { e.stopPropagation(); this._onAttachMenuSelect(e.detail.id); }}
      @range-input=${(e: CustomEvent<{ value: number }>) => { e.stopPropagation(); this._setRangeValue(e.detail.value, false); }}
      @range-change=${(e: CustomEvent<{ value: number }>) => { e.stopPropagation(); this._setRangeValue(e.detail.value, true); }}
      @request-close=${() => this._closeAttachMenu()}
    ></wa-menu>`;
  }

  /** Tell each provider the active chat id when it differs from the last id
   *  that provider was told. Called on every state update and whenever the
   *  provider list changes, so a provider hears the first chat, each new chat,
   *  each switch, and the current chat when it is added later. A throw is
   *  logged and ignored; it never breaks the panel. */
  protected _notifyProviderSessions(providers: AttachmentProvider[]): void {
    const id = this._state?.activeSessionId || "";
    if (!id) return;
    for (const p of providers) {
      if (this._providerSessionIds.get(p) === id) continue;
      this._providerSessionIds.set(p, id);
      try {
        p.onSessionChange?.(id);
      } catch (err) {
        console.error(`[web-agent] attachment provider "${p.id}" onSessionChange threw — ignored:`, err);
      }
    }
  }

  /** Rebuild the change subscriptions when the provider list changes.
   *
   *  Called from every state update, and the resolved list is usually the same
   *  objects in the same order, so an unchanged list keeps its subscriptions
   *  instead of being torn down and rebuilt. */
  protected _syncAttachmentProviders(): void {
    const providers = this._resolveProviders();
    for (const p of providers) {
      if (!p.attachPreferences || this._preferencesAttachedProviders.has(p)) continue;
      this._preferencesAttachedProviders.add(p);
      p.attachPreferences(this._attachPreferencesApi());
    }
    this._notifyProviderSessions(providers);
    const prev = this._subscribedProviders;
    if (prev && prev.length === providers.length && prev.every((p, i) => p === providers[i])) {
      return;
    }
    this._subscribedProviders = [...providers];
    for (const p of providers) {
      if (!this._composerAttachedProviders.has(p) && p.attachComposer) {
        this._composerAttachedProviders.add(p);
        p.attachComposer(this._attachComposerApi());
      }
    }
    for (const un of this._attachmentUnsubs) un();
    this._attachmentUnsubs = providers.flatMap((p) => {
      const un = p.subscribe?.(() => {
        this._updateSendButtonState();
        if (this._attachMenuFor === p.id) this._refreshAttachMenu(p);
        else this.requestUpdate();
      });
      return un ? [un] : [];
    });
  }

  /** The one `ComposerApi` handed to every provider's `attachComposer()`.
   *  The same object is reused, so every provider writes into the same composer. */
  protected _attachComposerApi(): ComposerApi {
    return (this._composerApiObj ??= {
      insertText: (text: string) => this._insertComposerText(text),
      getText: () => this._getComposerText(),
      appendText: (text: string) => this._appendComposerText(text),
      replaceEnd: (previous: string, next: string) => this._replaceComposerEnd(previous, next),
      submit: () => this._handleSend(),
    });
  }

  /** The one `SessionPreferences` handed to every provider. It always uses the
   *  panel's current session, so it stays valid when the host sets another one. */
  private _attachPreferencesApi(): SessionPreferences {
    return (this._preferencesObj ??= {
      // Optional: a host's own session object can predate `preferences`.
      get: (key) => this._session?.preferences?.get(key),
      set: (key, value) => this._session?.preferences?.set(key, value),
    });
  }

  protected _hasPendingAttachments(): boolean {
    return this._resolveProviders().some((p) => p.hasPending());
  }

  /** True while any attachment provider works in the input box: it holds
   *  pending data, its `view().active` is true, or its slot shows content (for
   *  example a dictation error). The prompt suggestions hide while this is
   *  true (chat-panel-suggestions.ts). */
  protected _providersBusy(): boolean {
    return this._resolveProviders().some(
      (p) => p.hasPending() || p.view?.().active === true || slotShowsContent(p.slot?.()),
    );
  }

  /** First provider that consumes the event wins. */
  protected _forwardToProviders<E extends Event>(
    pick: (p: AttachmentProvider) => ((e: E) => boolean) | undefined,
    e: E,
  ): void {
    for (const p of this._resolveProviders()) {
      if (pick(p)?.(e)) { e.preventDefault(); return; }
    }
  }


  /** Called on every `<wa-text-area>` keystroke — updates the reactive field
   *  so a later render (triggered by anything else) never clobbers what was
   *  typed, then re-renders only when the Stop/Send choice, the Send button's
   *  enabled state, or "the box is empty" actually flips. A redraw on every
   *  keystroke would replace every rendered block element and rebuild each
   *  chart. The render is a microtask, so it lands in the same frame as the
   *  field's own height change and the suggestions never show at a new height. */
  protected _onComposerInput(value: string): void {
    this._composerValue = value;
    this._syncComposerControls();
    // The "/" menu tracks what is typed. It writes into its own
    // element and never calls requestUpdate(), so the rule above holds.
    this._updateSlashMenu();
  }

  protected _hasContent(): boolean {
    return this._composerValue.trim().length > 0 || this._hasPendingAttachments();
  }

  /** Re-renders only when the Stop/Send choice, the Send button's enabled
   *  state, or whether the box is empty actually changed. The last one decides
   *  whether the prompt suggestions show (chat-panel-suggestions.ts). */
  protected _syncComposerControls(): void {
    const showStop = this._showStopButton();
    const hasContent = this._hasContent();
    const composerEmpty = this._composerValue.length === 0;
    if (
      this._lastShowStop !== showStop ||
      this._lastHasContent !== hasContent ||
      this._lastComposerEmpty !== composerEmpty
    ) {
      this._lastShowStop = showStop;
      this._lastHasContent = hasContent;
      this._lastComposerEmpty = composerEmpty;
      this.requestUpdate();
    }
  }

  protected _updateSendButtonState() {
    this._lastHasContent = this._hasContent();
    this._lastComposerEmpty = this._composerValue.length === 0;
  }

  /** running or compacting + empty composer → Stop; every other case → Send
   *  (not running is always Send, disabled when empty; running + typed
   *  content is Send, enabled — sends/queues via the existing path). */
  protected _showStopButton(): boolean {
    return (this.running || this.compacting) && !this._hasContent();
  }
}

/** Same rows: same order, ids, labels, badges and checks. */
function sameItems(a: WaMenuItem[], b: WaMenuItem[]): boolean {
  return a.length === b.length
    && a.every((x, i) => x.id === b[i].id && x.label === b[i].label && x.badge === b[i].badge && x.checked === b[i].checked);
}
