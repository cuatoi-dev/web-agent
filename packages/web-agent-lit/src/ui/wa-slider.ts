import { WaElement } from "./wa-element-base.js";
import type { WaSliderDetail } from "./types.js";

/** `<wa-slider>`: a vertical range input. Up is the maximum value. It fires
 *  `value-input` while the value changes and `value-change` when the change
 *  ends (the end of a drag, or one key press). */
export class WaSlider extends WaElement {
  private _value = 0;
  private _min = 0;
  private _max = 100;
  private _step = 1;
  private _label = "";
  private _disabled = false;

  get value(): number { return this._value; }
  set value(v: number) {
    if (v === this._value) return;
    this._value = v;
    if (this._inner) this.sync();
  }
  get min(): number { return this._min; }
  set min(v: number) {
    if (v === this._min) return;
    this._min = v;
    if (this._inner) this.sync();
  }
  get max(): number { return this._max; }
  set max(v: number) {
    if (v === this._max) return;
    this._max = v;
    if (this._inner) this.sync();
  }
  get step(): number { return this._step; }
  set step(v: number) {
    if (v === this._step) return;
    this._step = v;
    if (this._inner) this.sync();
  }
  get label(): string { return this._label; }
  set label(v: string) {
    if (v === this._label) return;
    this._label = v;
    if (this._inner) this.sync();
  }
  get disabled(): boolean { return this._disabled; }
  set disabled(v: boolean) {
    if (v === this._disabled) return;
    this._disabled = v;
    if (this._inner) this.sync();
  }

  protected build(): HTMLElement {
    const input = document.createElement("input");
    input.type = "range";
    input.className = "wa-slider";
    input.setAttribute("aria-orientation", "vertical");
    input.addEventListener("input", () => {
      const value = Number(input.value);
      this._value = value;
      this.paint(value);
      this.fire("value-input", { value } satisfies WaSliderDetail);
    });
    input.addEventListener("change", () => {
      const value = Number(input.value);
      this._value = value;
      this.paint(value);
      this.fire("value-change", { value } satisfies WaSliderDetail);
    });
    return input;
  }

  protected sync(): void {
    const input = this._inner as HTMLInputElement;
    input.min = String(this._min);
    input.max = String(this._max);
    input.step = String(this._step);
    if (Number(input.value) !== this._value) input.value = String(this._value);
    input.disabled = this._disabled;
    input.setAttribute("aria-label", this._label);
    this.paint(this._value);
  }

  /** The filled part of the track follows the value. The rules in registry-styles.ts read the variable. */
  private paint(value: number): void {
    const span = this._max - this._min;
    const pct = span <= 0 ? 0 : Math.min(100, Math.max(0, ((value - this._min) / span) * 100));
    (this._inner as HTMLInputElement).style.setProperty("--web-agent-slider-pct", `${pct}%`);
  }
}

/** Defines `<wa-slider>` unless the page's own element set defined it first. */
export function defineSliderElement(): void {
  if (!customElements.get("wa-slider")) customElements.define("wa-slider", WaSlider);
}
