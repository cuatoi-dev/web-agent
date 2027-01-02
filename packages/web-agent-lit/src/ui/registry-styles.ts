/** Rules for the primitives the default registry builds (`ui/registry.ts`).
 *
 *  They live here, and not in `ui/registry.ts`, for two reasons:
 *  - CSS rules are tree-scoped, so the panel renders them as a `<style>` inside
 *    itself and they reach the panel wherever a host mounts it, shadow root
 *    included. Nothing is written to `document.head`.
 *  - `apps/cat-store/webpack.config.js` replaces any request ending in
 *    `ui/registry.js`. A constant exported from that module would be `undefined`
 *    in the cat-store bundle; this file's request does not match that pattern.
 */
export const REGISTRY_STYLES = `
.wa-btn {
  font-family: inherit;
  font-size: 1rem;
  padding: var(--wa-padding-m, 8px) var(--wa-padding-xl, 16px);
  border-radius: var(--wa-border-radius-l, 8px);
  border: 1px solid var(--wa-border-color, #c4c7c5);
  background-color: var(--wa-action-color-info, #1a73e8);
  color: var(--wa-action-text-color-info, #ffffff);
  cursor: pointer;
  box-sizing: border-box;
}
.wa-btn:hover:not(:disabled) {
  background-color: color-mix(in srgb, var(--wa-action-color-info, #1a73e8) 85%, var(--wa-black-color, #000000));
}
.wa-btn:disabled {
  opacity: 0.5;
  cursor: not-allowed;
}
.wa-btn.wa-btn-secondary {
  background-color: transparent;
  color: var(--wa-action-color-info, #1a73e8);
  border: 1px solid var(--wa-action-color-info, #1a73e8);
}
.wa-btn.wa-btn-secondary:hover:not(:disabled) {
  background-color: var(--wa-action-color-info-10opc, rgba(26, 115, 232, 0.1));
}
.wa-btn.wa-btn-danger {
  background-color: var(--wa-action-color-error, #d93025);
  color: var(--wa-action-text-color-error, #ffffff);
  border-color: var(--wa-action-color-error, #d93025);
}
.wa-btn.wa-btn-danger:hover:not(:disabled) {
  background-color: color-mix(in srgb, var(--wa-action-color-error, #d93025) 85%, var(--wa-black-color, #000000));
}

.wa-icon-btn {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 40px;
  height: 40px;
  border-radius: 50%;
  border: none;
  background: transparent;
  color: inherit;
  cursor: pointer;
  padding: 0;
  box-sizing: border-box;
  outline: none;
}
.wa-icon-btn:hover {
  background-color: var(--wa-action-color-info-10opc, rgba(0, 0, 0, 0.05));
}
.wa-icon-btn:focus-visible {
  outline: 2px solid var(--wa-text-color, #c4c7c5);
  outline-offset: 2px;
}
.wa-icon-btn:disabled {
  opacity: 0.5;
  cursor: not-allowed;
}

.wa-menu-item {
  background: none;
}
.wa-menu-item:hover:not(:disabled),
.wa-menu-item:focus-visible:not(:disabled) {
  background-color: var(--wa-dropdown-item-hover-background-color, rgba(26, 115, 232, 0.1));
}

.wa-icon {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  vertical-align: middle;
  line-height: 1;
  color: inherit;
}
.wa-icon svg {
  width: 1em;
  height: 1em;
  fill: currentColor;
}
.wa-menu-icon {
  font-size: var(--wa-icon-size-m);
  margin-inline-end: var(--wa-padding-m);
}
.wa-menu-item:has(> .wa-menu-check),
.wa-menu-item:has(> .wa-menu-badge) {
  align-items: center;
  gap: var(--wa-padding-m, 8px);
}
.wa-menu-check {
  flex: none;
  width: 1em;
  height: 1em;
  font-size: var(--wa-icon-size-m, 20px);
  color: var(--wa-dropdown-item-text-color, var(--wa-text-color, #1f1f1f));
}
.wa-menu-badge {
  margin-inline-start: auto;
  color: var(--wa-label-color, #5f6368);
  font-size: var(--wa-font-size-s, 12px);
  font-weight: var(--wa-font-weight-bold, 700);
}
.wa-icon-btn svg {
  display: block;
}

.wa-input-container {
  display: flex;
  align-items: center;
  border: 1px solid var(--wa-border-color, #c4c7c5);
  border-radius: var(--wa-border-radius-l, 8px);
  padding: var(--wa-padding-s, 4px) var(--wa-padding-m, 8px);
  background-color: var(--wa-input-background-color, #ffffff);
  box-sizing: border-box;
}
.wa-input-container.disabled {
  background-color: var(--wa-background-color-500, #f1f3f4);
  opacity: 0.7;
}
.wa-input {
  flex: 1;
  border: none;
  background: transparent;
  outline: none;
  font-family: inherit;
  font-size: 1rem;
  padding: 6px var(--wa-padding-s, 4px);${/* eslint-disable-line wa/no-raw-spacing -- 6px is not on the theme spacing ladder (between --wa-padding-s 4px and --wa-padding-m 8px); tokenizing would snap the rendered value and change the layout. */ ""}
  color: inherit;
}
.wa-input:disabled {
  cursor: not-allowed;
}
.wa-textarea {
  flex: 1;
  border: none;
  background: transparent;
  outline: none;
  font-family: inherit;
  font-size: 1rem;
  padding: 6px var(--wa-padding-s, 4px);${/* eslint-disable-line wa/no-raw-spacing -- 6px is not on the theme spacing ladder (between --wa-padding-s 4px and --wa-padding-m 8px); tokenizing would snap the rendered value and change the layout. */ ""}
  color: inherit;
  resize: none;
  box-sizing: border-box;
  overflow-y: hidden;
  line-height: 1.4;
  height: auto;
}
.wa-textarea::placeholder {
  color: var(--wa-input-placeholder-color);
}
.wa-textarea:disabled {
  cursor: not-allowed;
}

/* The range column of the context menu: the value above the slider, the icon below.
   Tokens: the accent (--wa-action-color-info) and --wa-label-color both measure 3:1 or
   more against --wa-dropdown-background-color in all three themes (4.19/4.18/4.57 and
   8.55/6.22/5.56). */
.wa-attach-range {
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: space-between;
  gap: var(--wa-padding-s, 4px);
  padding: var(--wa-padding-m, 8px) 0;
  inline-size: 52px;
  block-size: 132px;
  box-sizing: border-box;
  flex: none;
}
wa-menu[data-range-rows] .wa-attach-range {
  border-inline-end: 1px solid var(--wa-dropdown-border-color, #ccc);
}
/* The rows of the default menu sit centred beside the column when they are shorter. */
wa-menu[data-range-rows] ul {
  align-self: center;
}
.wa-range-value {
  color: var(--wa-dropdown-item-text-color, #000000);
  font-family: var(--wa-font-family, sans-serif);
  font-size: var(--wa-font-size-s, 12px);
  line-height: 1;
  white-space: nowrap;
}
.wa-range-icon {
  font-size: var(--wa-icon-size-m, 20px);
  color: var(--wa-dropdown-item-text-color, #000000);
}
wa-slider {
  display: flex;
  flex: 1 1 92px;
  min-height: 64px;
  width: 20px;
}
.wa-slider {
  -webkit-appearance: none;
  appearance: none;
  writing-mode: vertical-lr;
  direction: rtl;
  /* Vertical writing mode: inline-size is the height here, so width and height
     stay physical. The host sizes this input to the height of the column. */
  width: 20px;
  height: 100%;
  min-height: 0;
  flex: 1 1 auto;
  margin: 0;
  background: transparent;
  cursor: pointer;
}
.wa-slider:focus-visible {
  outline: 2px solid var(--wa-outline-color, #1a73e8);
  outline-offset: 2px;
}
.wa-slider:disabled {
  cursor: default;
  opacity: 0.5;
}
.wa-slider::-webkit-slider-runnable-track {
  width: 4px;
  height: 100%;
  border-radius: var(--wa-border-radius-m, 4px);
  background: linear-gradient(
    to top,
    var(--wa-action-color-info, #1a73e8) 0 var(--web-agent-slider-pct, 0%),
    var(--wa-label-color, #5f6368) var(--web-agent-slider-pct, 0%) 100%
  );
}
.wa-slider::-webkit-slider-thumb {
  -webkit-appearance: none;
  appearance: none;
  width: 14px;
  height: 14px;
  border: none;
  border-radius: 50%;
  background: var(--wa-action-color-info, #1a73e8);
  margin-left: -5px;
}
.wa-slider::-moz-range-track {
  width: 4px;
  height: 100%;
  border-radius: var(--wa-border-radius-m, 4px);
  background: var(--wa-label-color, #5f6368);
}
.wa-slider::-moz-range-progress {
  width: 4px;
  border-radius: var(--wa-border-radius-m, 4px);
  background: var(--wa-action-color-info, #1a73e8);
}
.wa-slider::-moz-range-thumb {
  width: 14px;
  height: 14px;
  border: none;
  border-radius: 50%;
  background: var(--wa-action-color-info, #1a73e8);
}

.wa-checkbox-label {
  display: inline-flex;
  align-items: center;
  gap: var(--wa-padding-m, 8px);
  cursor: pointer;
  user-select: none;
  font-family: inherit;
  font-size: 1rem;
}
.wa-checkbox {
  cursor: pointer;
  width: 18px;
  height: 18px;
}

.wa-progress {
  width: 100%;
  height: 4px;
}

/* No CSS animation here: a running @keyframes makes Blink tick
   DocumentAnimations on the main thread on every 60 Hz frame for the whole
   length of a turn. <wa-working-dots> drives the same fade and pulse from a
   timer instead (ui/wa-elements.ts). The @keyframes below stay defined so the
   stylesheet text keeps its keyframes. */
.wa-working-dots {
  display: flex;
  gap: var(--wa-padding-s, 4px);
  padding: var(--wa-padding-l, 12px) var(--wa-padding-xl, 16px);
  align-items: center;
  /* Layout, style and paint containment: the three spans only ever change
     their own transform, so this stops each working-dots frame from forcing
     Blink to re-run layer overlap analysis for the whole scrolling message
     list. */
  contain: layout style paint;
}
.wa-working-dots span {
  /* Foreground token, not the border token: --wa-border-color is a line
     colour and sits within 1.25:1-1.82:1 of --wa-background-color in every
     shipped theme, which made the dots invisible. */
  width: 6px; height: 6px; border-radius: 50%; background: var(--wa-text-color, #c4c7c5); will-change: transform;
}
@keyframes wa-bounce { 0%, 80%, 100% { transform: scale(0); } 40% { transform: scale(1); } }
@keyframes wa-fade-in { from { opacity: 0; } to { opacity: 1; } }
`;
