import { iconNode } from "./icon-svgs.js";
import type { WaRangeColumn, WaRangeSpec, WaSliderLike } from "./types.js";
import { defineSliderElement } from "./wa-slider.js";

/** Builds the range column once. Both menu implementations reuse it. */
export function createRangeColumn(): WaRangeColumn {
  defineSliderElement();
  const el = document.createElement("div");
  el.className = "wa-attach-range";
  const output = document.createElement("output");
  output.className = "wa-range-value";
  const slider = document.createElement("wa-slider") as WaSliderLike;
  const icon = document.createElement("span");
  icon.className = "wa-icon wa-range-icon";
  icon.setAttribute("aria-hidden", "true");
  el.append(output, slider, icon);
  return { el, output, slider, icon, drawnIcon: "" };
}

/** Writes the spec into the column. The slider and its icon element are kept. */
export function syncRangeColumn(col: WaRangeColumn, spec: WaRangeSpec): void {
  const text = spec.format ? spec.format(spec.value) : String(Math.round(spec.value));
  if (col.output.textContent !== text) col.output.textContent = text;
  col.slider.label = spec.label;
  col.slider.min = spec.min;
  col.slider.max = spec.max;
  col.slider.step = spec.step;
  col.slider.value = spec.value;
  const name = spec.icon ?? "volume_up";
  if (col.drawnIcon !== name) {
    col.icon.replaceChildren(iconNode(name));
    col.drawnIcon = name;
  }
}

/** Re-fires the slider's two events on the menu, which the composer listens to. */
export function wireRangeColumn(
  col: WaRangeColumn,
  fire: (type: string, detail: { value: number }) => void,
): void {
  const detailOf = (e: Event) => (e as CustomEvent<{ value: number }>).detail;
  col.slider.addEventListener("value-input", (e) => { e.stopPropagation(); fire("range-input", detailOf(e)); });
  col.slider.addEventListener("value-change", (e) => { e.stopPropagation(); fire("range-change", detailOf(e)); });
}
