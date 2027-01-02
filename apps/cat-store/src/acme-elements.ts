import "@material/web/button/filled-button.js";
import "@material/web/button/outlined-button.js";
import "@material/web/iconbutton/icon-button.js";
import "@material/web/checkbox/checkbox.js";
import "@material/web/progress/linear-progress.js";
import { AcmeElement } from "./acme-element-base";
import { iconNode } from "./acme-icon-svgs";
import { AcmeMenu, AcmeTextInput, AcmeTextArea } from "./acme-fields";
import { WaSlider } from "@cuatoi/web-agent-lit/ui/wa-slider";
import type { WaButtonVariant, WaElementEntry } from "@cuatoi/web-agent-lit";

/** Removes the `<md-ripple>` a Material button or checkbox renders into its
 *  shadow root. Those components offer no `renderRipple` hook, so the element
 *  is detached once its first render settles. The press Web Animation and the
 *  opacity transition it runs cost ~600 ms of 60 Hz compositor frames per
 *  press. */
function stripShadowRipple(el: HTMLElement): void {
  void (el as HTMLElement & { updateComplete?: Promise<boolean> }).updateComplete?.then(() => {
    el.shadowRoot?.querySelector("md-ripple")?.remove();
  });
}

export class AcmeButton extends AcmeElement {
  static get observedAttributes() { return ["label", "variant"]; }
  private _label = "";
  private _variant: WaButtonVariant = "primary";
  private _disabled = false;
  get label() { return this._label; }
  set label(v: string) { if (v === this._label) return; this._label = v; if (this._inner) this.sync(); }
  get variant() { return this._variant; }
  set variant(v: WaButtonVariant) { if (v === this._variant) return; this._variant = v; if (this._inner) this.sync(); }
  get disabled() { return this._disabled; }
  set disabled(v: boolean) { if (v === this._disabled) return; this._disabled = v; if (this._inner) this.sync(); }
  private make(): HTMLElement {
    const btn = document.createElement(this._variant === "secondary" ? "md-outlined-button" : "md-filled-button");
    stripShadowRipple(btn);
    btn.addEventListener("click", (e) => {
      e.stopPropagation();
      if (this._disabled) { e.preventDefault(); return; }
      this.fire("press");
    });
    return btn;
  }
  protected build(): HTMLElement { return this.make(); }
  protected sync(): void {
    const wanted = this._variant === "secondary" ? "md-outlined-button" : "md-filled-button";
    if (this._inner!.localName !== wanted) {
      const root = this.getRootNode() as Document | ShadowRoot;
      const hadFocus = root.activeElement === this._inner;
      const next = this.make() as HTMLElement & { updateComplete?: Promise<boolean> };
      this._inner!.replaceWith(next);
      this._inner = next;
      if (hadFocus) {
        next.focus();
        if (root.activeElement !== next) {
          void next.updateComplete?.then(() => { if (this._inner === next) next.focus(); });
        }
      }
    }
    const btn = this._inner as HTMLElement & { disabled: boolean };
    let label = btn.querySelector<HTMLElement>(":scope > .acme-btn-label");
    if (!label) {
      label = document.createElement("span");
      label.className = "acme-btn-label";
      btn.textContent = "";
      btn.appendChild(label);
    }
    if (label.textContent !== this._label) label.textContent = this._label;
    btn.disabled = this._disabled;
    if (this._variant === "danger") {
      btn.style.setProperty("--md-filled-button-container-color", "var(--wa-action-color-error, #d93025)");
      btn.style.setProperty("--md-filled-button-label-text-color", "var(--wa-action-text-color-error, #ffffff)");
    } else {
      btn.style.removeProperty("--md-filled-button-container-color");
      btn.style.removeProperty("--md-filled-button-label-text-color");
    }
  }
}

export class AcmeIconButton extends AcmeElement {
  static get observedAttributes() { return ["icon", "label"]; }
  private _icon = "";
  private _label = "";
  private _disabled = false;
  private _drawnIcon: string | null = null;
  get icon() { return this._icon; }
  set icon(v: string) { if (v === this._icon) return; this._icon = v; if (this._inner) this.sync(); }
  get label() { return this._label; }
  set label(v: string) { if (v === this._label) return; this._label = v; if (this._inner) this.sync(); }
  get disabled() { return this._disabled; }
  set disabled(v: boolean) { if (v === this._disabled) return; this._disabled = v; if (this._inner) this.sync(); }
  protected build(): HTMLElement {
    const btn = document.createElement("md-icon-button") as unknown as HTMLElement & { renderRipple?: () => string };
    // No ripple element is ever created for this button: the override runs
    // before the first render, so Material's template gets no `<md-ripple>`.
    btn.renderRipple = () => "";
    btn.addEventListener("click", (e) => { e.stopPropagation(); if (!this._disabled) this.fire("press"); });
    return btn;
  }
  protected sync(): void {
    const btn = this._inner as HTMLElement & { disabled: boolean };
    btn.disabled = this._disabled;
    btn.setAttribute("aria-label", this._label);
    if (this._drawnIcon !== this._icon) { btn.replaceChildren(iconNode(this._icon)); this._drawnIcon = this._icon; }
  }
}

export class AcmeIcon extends AcmeElement {
  static get observedAttributes() { return ["name", "label"]; }
  private _name = "";
  private _label = "";
  private _drawnName: string | null = null;
  get name() { return this._name; }
  set name(v: string) { if (v === this._name) return; this._name = v; if (this._inner) this.sync(); }
  get label() { return this._label; }
  set label(v: string) { if (v === this._label) return; this._label = v; if (this._inner) this.sync(); }
  protected build(): HTMLElement { const span = document.createElement("span"); span.className = "wa-icon"; return span; }
  protected sync(): void {
    const span = this._inner!;
    if (this._label) { span.setAttribute("aria-label", this._label); span.setAttribute("role", "img"); span.removeAttribute("aria-hidden"); }
    else { span.removeAttribute("aria-label"); span.removeAttribute("role"); span.setAttribute("aria-hidden", "true"); }
    if (this._drawnName !== this._name) { span.replaceChildren(iconNode(this._name)); this._drawnName = this._name; }
  }
}

export class AcmeCheckbox extends AcmeElement {
  static get observedAttributes() { return ["label"]; }
  private _checked = false;
  private _label = "";
  private _disabled = false;
  private _input: (HTMLElement & { checked: boolean; disabled: boolean }) | null = null;
  private _text: HTMLSpanElement | null = null;
  get checked() { return this._checked; }
  set checked(v: boolean) { if (v === this._checked) return; this._checked = v; if (this._inner) this.sync(); }
  get label() { return this._label; }
  set label(v: string) { if (v === this._label) return; this._label = v; if (this._inner) this.sync(); }
  get disabled() { return this._disabled; }
  set disabled(v: boolean) { if (v === this._disabled) return; this._disabled = v; if (this._inner) this.sync(); }
  protected build(): HTMLElement {
    const wrapper = document.createElement("label");
    wrapper.style.display = "inline-flex";
    wrapper.style.alignItems = "center";
    wrapper.style.gap = "8px";
    wrapper.style.cursor = "pointer";
    wrapper.style.fontFamily = "inherit";
    const cb = document.createElement("md-checkbox") as HTMLElement & { checked: boolean; disabled: boolean };
    stripShadowRipple(cb);
    cb.addEventListener("change", () => { this._checked = cb.checked; this.fire("checked-change", { checked: cb.checked }); });
    const span = document.createElement("span");
    span.style.color = "var(--wa-text-color, #202124)";
    wrapper.append(cb, span);
    this._input = cb;
    this._text = span;
    return wrapper;
  }
  protected sync(): void {
    this._input!.checked = this._checked;
    this._input!.disabled = this._disabled;
    if (this._text!.textContent !== this._label) this._text!.textContent = this._label;
  }
}

export class AcmeProgress extends AcmeElement {
  private _indeterminate = false;
  get indeterminate() { return this._indeterminate; }
  set indeterminate(v: boolean) { if (v === this._indeterminate) return; this._indeterminate = v; if (this._inner) this.sync(); }
  protected build(): HTMLElement { const p = document.createElement("md-linear-progress"); p.style.width = "100%"; return p; }
  protected sync(): void { (this._inner as HTMLElement & { indeterminate: boolean }).indeterminate = this._indeterminate; }
}

/** The three dot transforms one pulse step shows, in source order. Cycled on a
 *  timer rather than a CSS `@keyframes` animation: a running keyframe animation
 *  keeps Blink stepping `DocumentAnimations` on the main thread on every frame
 *  for the whole turn. Kept in step with `WaWorkingDots` (web-agent-lit
 *  `ui/wa-elements.ts`). */
const DOT_REST_FRAMES: readonly [string, string, string] = ["scale(1)", "scale(1)", "scale(1)"];
const DOT_FRAMES: readonly (readonly [string, string, string])[] = [
  ["scale(1)", "scale(0.35)", "scale(0.2)"],
  ["scale(0.35)", "scale(1)", "scale(0.35)"],
  ["scale(0.2)", "scale(0.35)", "scale(1)"],
  ["scale(0.2)", "scale(0.2)", "scale(0.2)"],
];

/** One pulse step every 350 ms: four steps make the original 1.4 s cycle. */
const DOT_PULSE_MS = 350;

export class AcmeWorkingDots extends AcmeElement {
  private _fadeTimer: ReturnType<typeof setTimeout> | null = null;
  private _pulseTimer: ReturnType<typeof setInterval> | null = null;
  private _dots: HTMLSpanElement[] = [];
  private _step = 0;

  protected build(): HTMLElement {
    const el = document.createElement("div");
    el.className = "wa-working-dots";
    el.style.display = "flex";
    el.style.gap = "4px";
    el.style.padding = "12px 16px";
    el.style.alignItems = "center";
    // Layout, style and paint containment: the three spans only ever change
    // their own transform, so this stops each working-dots frame from forcing
    // Blink to re-run layer overlap analysis for the whole message list.
    el.style.contain = "layout style paint";
    const dotCss = "width:6px;height:6px;border-radius:50%;background:var(--wa-text-color, #c4c7c5);will-change:transform";
    el.innerHTML = `<span style="${dotCss}"></span><span style="${dotCss}"></span><span style="${dotCss}"></span>`;
    this._dots = Array.from(el.querySelectorAll("span"));
    return el;
  }

  connectedCallback(): void {
    super.connectedCallback();
    this._stopTimers();
    const wrap = this._inner;
    if (!wrap) return;
    wrap.style.opacity = "0";
    this._fadeTimer = setTimeout(() => {
      this._fadeTimer = null;
      wrap.style.opacity = "1";
    }, 400);
    const reduced =
      typeof window !== "undefined" &&
      typeof window.matchMedia === "function" &&
      window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    if (reduced) {
      this._applyFrame(DOT_REST_FRAMES);
      return;
    }
    this._step = 0;
    this._applyFrame(DOT_FRAMES[0]);
    this._pulseTimer = setInterval(() => {
      if (typeof document !== "undefined" && document.hidden) return;
      this._step = (this._step + 1) % DOT_FRAMES.length;
      this._applyFrame(DOT_FRAMES[this._step]);
    }, DOT_PULSE_MS);
  }

  disconnectedCallback(): void {
    this._stopTimers();
  }

  /** `_freezeOlderDots()` parks a dot by setting its inline `animation` to
   *  `none`; a frozen dot keeps its parked scale. The cached spans and
   *  prebuilt transform strings keep a tick off both the DOM query and the
   *  string allocation, and a dot whose scale did not change gets no style
   *  write at all. */
  private _applyFrame(transforms: readonly [string, string, string]): void {
    const dots = this._dots;
    for (let i = 0; i < dots.length; i++) {
      const dot = dots[i];
      if (dot.style.animation === "none") continue;
      const next = transforms[i];
      if (dot.style.transform !== next) dot.style.transform = next;
    }
  }

  private _stopTimers(): void {
    if (this._fadeTimer !== null) {
      clearTimeout(this._fadeTimer);
      this._fadeTimer = null;
    }
    if (this._pulseTimer !== null) {
      clearInterval(this._pulseTimer);
      this._pulseTimer = null;
    }
  }

  protected sync(): void {}
}

export const ACME_ELEMENTS: readonly WaElementEntry[] = [
  ["wa-button", AcmeButton], ["wa-icon-button", AcmeIconButton],
  ["wa-icon", AcmeIcon], ["wa-checkbox", AcmeCheckbox],
  ["wa-menu", AcmeMenu], ["wa-text-input", AcmeTextInput],
  ["wa-text-area", AcmeTextArea], ["wa-progress", AcmeProgress],
  ["wa-working-dots", AcmeWorkingDots],
  // Material Web 2.4.1 has no vertical slider (md-slider is horizontal only), so
  // cat-store takes the library's own slider. Its colours come from the theme tokens.
  ["wa-slider", WaSlider],
];
