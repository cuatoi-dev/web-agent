/** `<wa-button>` visual variant. */
export type WaButtonVariant = "primary" | "secondary" | "danger";

/** One `<wa-menu>` entry. `id` comes back in the `select` event. */
export interface WaMenuItem {
  id: string;
  label: string;
  disabled?: boolean;
  icon?: string;
  /** Set: the row is a `menuitemradio` and shows a check mark while `true`.
   *  Absent: an ordinary row. */
  checked?: boolean;
  /** Short text at the end of the row, for example "VI". */
  badge?: string;
}

/** `detail` of `<wa-menu>`'s `select` event. */
export interface WaSelectDetail { id: string; }

/** `detail` of `<wa-checkbox>`'s `checked-change` event. */
export interface WaCheckedChangeDetail { checked: boolean; }

/** `detail` of `value-input` from `<wa-text-input>` and `<wa-text-area>`. */
export interface WaValueInputDetail { value: string; }

/** `detail` of `value-input` and `value-change` from `<wa-slider>`. */
export interface WaSliderDetail { value: number; }

/** A tag name and the class a registry registers under it. */
export type WaElementEntry = readonly [tag: string, cls: CustomElementConstructor];

/** What a menu's range column shows. The composer builds it from `contextRange()`. */
export interface WaRangeSpec {
  /** Accessible name of the slider, for example "Volume". */
  label: string;
  value: number;
  min: number;
  max: number;
  step: number;
  /** Registry icon name below the slider, for example "volume_up". */
  icon?: string;
  /** Text above the slider. Default: the rounded value. */
  format?: (value: number) => string;
}

/** The part of `<wa-slider>` a range column uses. */
export interface WaSliderLike extends HTMLElement {
  value: number;
  min: number;
  max: number;
  step: number;
  label: string;
  disabled: boolean;
}

export interface WaRangeColumn {
  /** The column element: the number, the slider and the icon. */
  el: HTMLDivElement;
  output: HTMLOutputElement;
  slider: WaSliderLike;
  icon: HTMLSpanElement;
  /** Last icon name drawn, so an unchanged icon is not redrawn. */
  drawnIcon: string;
}
