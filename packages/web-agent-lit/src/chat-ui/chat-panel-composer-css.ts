/** The input area, the composer and the "/" command menu.
 *
 *  One slice of the `<style>` block `AgentChatPanel.template()` renders,
 *  moved verbatim out of chat-panel.ts. The slices are concatenated back
 *  together inside the same single `<style>` element, so the emitted CSS
 *  text is unchanged.
 *
 *  The trailing slice is the context gauge's own rules, which the gauge omits
 *  from its own template while it sits inside the panel (chat-ui/
 *  context-gauge.ts). The todo indicator's and the schedule clock's rules
 *  follow the same pattern. */
import { CONTEXT_GAUGE_CSS } from "./context-gauge.js";
import { SCHEDULE_CLOCK_CSS } from "./schedule-clock.js";
import { TODO_INDICATOR_CSS } from "./todo-indicator.js";

/** One rule per percent: `[data-progress="48"]` sets --web-agent-progress to 48%. An attribute cannot
 *  reach CSS as a length in today's browsers (attr() with a type is not in Chrome 137), so the value
 *  comes from a rule. 101 short rules. */
const PROGRESS_STEPS = Array.from(
  { length: 101 },
  (_, i) =>
    `        agent-chat-panel .composer-controls [data-attachment-provider][data-progress="${i}"] { --web-agent-progress: ${i}%; }`,
).join("\n");

export const PANEL_COMPOSER_CSS = `        agent-chat-panel .input-area {
          display: block;
          padding: var(--wa-padding-l, 0.5rem);   /* 8px, was 12px */
          background: var(--wa-background-color-700, white);
          border-top: 1px solid var(--wa-border-color, #f0f0f0);
        }
        agent-chat-panel .composer {
          display: flex;
          flex-direction: column;
          align-items: stretch;
          gap: var(--wa-padding-s, 0.25rem);
          border: 1px solid var(--wa-border-color, #c4c7c5);
          border-radius: 12px;${/* eslint-disable-line wa/no-raw-spacing -- 12px is not on the theme border-radius ladder (the xl step, --wa-border-radius-xl, is 16px in two themes and 10px in wa2-dark; neither matches 12px); tokenizing would snap the rendered value and change the layout. */ ""}
          padding: var(--wa-padding-m, 0.5rem);
          background: var(--wa-input-background-color, #fff);
          box-sizing: border-box;
          min-width: 0;
        }
        agent-chat-panel .composer > #input {
          border: none;
          border-radius: 0;
          background: transparent;
          padding: 0;
          width: 100%;
          box-sizing: border-box;
          min-width: 0;
          contain: layout style paint;
        }
        /* Provider slots, the first row inside the input box. Their spacing to
           the text field is the composer's own gap. A slot root that shows
           nothing is hidden, and the wrapper is hidden when no slot shows
           anything, so an empty wrapper adds no gap. "Shows something" = the
           root has a direct child that is not a <style> or <input> and is not
           empty. :has() cannot be nested, hence the two separate rules. A slot
           root without data-attachment-slot is always shown. */
        agent-chat-panel .composer-slots {
          display: flex;
          flex-direction: column;
          gap: var(--wa-padding-s, 0.25rem);
          min-width: 0;
        }
        agent-chat-panel .composer-slots:not(:has(> [data-attachment-slot] > :not(style, input):not(:empty))):not(:has(> :not([data-attachment-slot]))) {
          display: none;
        }
        agent-chat-panel .composer-slots > [data-attachment-slot]:not(:has(> :not(style, input):not(:empty))) {
          display: none;
        }
        agent-chat-panel .composer-slots > [data-attachment-slot] {
          margin: 0;
        }
        /* The buttons wrap to a second row when there is no room. The end group
           (usage ring, Send or Stop) is never split or squeezed, and sits at the
           right end of the last row. */
        agent-chat-panel .composer-controls {
          display: flex;
          flex-wrap: wrap;
          align-items: center;
          gap: var(--wa-padding-s, 0.25rem);
        }
        agent-chat-panel .composer-controls .composer-end {
          display: flex;
          flex: none;
          align-items: center;
          gap: var(--wa-padding-s, 0.25rem);
          margin-left: auto;
        }
        agent-chat-panel .composer-controls .composer-spacer {
          flex: 1;
          min-width: 0;
        }
        /* A long press opens the button's context menu, not a text selection or the iOS callout. */
        agent-chat-panel .composer-controls [data-attachment-provider] {
          -webkit-touch-callout: none;
          -webkit-user-select: none;
          user-select: none;
        }
        /* The badge of a provider button (AttachmentProviderView.badge), above the progress ring. */
        agent-chat-panel .composer-controls [data-attachment-provider][data-badge] {
          position: relative;
        }
        agent-chat-panel .composer-controls [data-attachment-provider][data-badge]::before {
          content: attr(data-badge);
          position: absolute;
          right: 0;
          bottom: 0;
          z-index: 1;
          padding: 0 var(--wa-padding-xs, 2px);
          border: 1px solid var(--wa-input-background-color, #ffffff);
          border-radius: var(--wa-border-radius-m, 4px);
          background: var(--wa-text-color, #1f1f1f);
          color: var(--wa-input-background-color, #ffffff);
          font-family: var(--wa-font-family, sans-serif);
          font-size: var(--wa-font-size-xs, 10px);
          font-weight: var(--wa-font-weight-bold, 700);
          line-height: 1.2;
          pointer-events: none;
        }
        /* The progress ring of a provider button (AttachmentProviderView.progress). It is drawn on
           the button's own host, so the button keeps its size, its place in the row and its focus
           ring. The bar is the info colour, the track the border colour, 2px wide. The bar is never
           shorter than 8 %: the track has less than 3:1 against the composer in every theme, so a
           ring at 0 % showed nothing after the press. The info colour has 4.18:1 or more. */
        agent-chat-panel .composer-controls [data-attachment-provider][data-progress] {
          position: relative;
        }
        agent-chat-panel .composer-controls [data-attachment-provider][data-progress]::after {
          content: "";
          position: absolute;
          inset: 0;
          border-radius: 50%;
          pointer-events: none;
          background: conic-gradient(
            var(--wa-action-color-info, #1976d2) 0 max(8%, var(--web-agent-progress, 0%)),
            var(--wa-border-color, #c9d0d6) 0
          );
          -webkit-mask: radial-gradient(farthest-side, transparent calc(100% - 2px), var(--wa-black-color, #000000) calc(100% - 2px));
          mask: radial-gradient(farthest-side, transparent calc(100% - 2px), var(--wa-black-color, #000000) calc(100% - 2px));
        }
${PROGRESS_STEPS}
        /* The "/" menu. Every colour is a --wa-* token; the
           literals are only the var() fallbacks, matching the history panel
           (chat-panel-history.ts:80-91). Contrast measured 2026-09-05 across
           wa1-dark, wa2-dark and wa2-light — see the refine's contrast
           table before changing any colour here. */
        agent-chat-panel .wa-slash-anchor {
          position: relative;
          display: block;
        }
        agent-chat-panel .wa-slash-menu {
          position: absolute;
          bottom: 100%;
          left: 0;
          right: 0;
          margin-bottom: var(--wa-padding-s, 4px);
          display: flex;
          flex-direction: column;
          box-sizing: border-box;
          overflow: hidden;
          background: var(--wa-dropdown-background-color, #ffffff);
          color: var(--wa-dropdown-item-text-color, #000000);
          border: 1px solid var(--wa-dropdown-border-color, #cccccc);
          border-radius: var(--wa-dropdown-border-radius, 4px);
          box-shadow: var(--wa-dropdown-elevation, 0 4px 12px rgba(0, 0, 0, 0.15));
          z-index: 10000;
        }
        agent-chat-panel .wa-slash-menu[hidden] {
          display: none;
        }
        agent-chat-panel .wa-slash-list {
          overflow-y: auto;
          min-height: 0;
        }
        agent-chat-panel .wa-slash-row {
          display: flex;
          align-items: center;
          gap: var(--wa-padding-s, 4px);
          padding: var(--wa-dropdown-item-padding, 8px);
          cursor: pointer;
          font-size: var(--wa-dropdown-item-font-size, 14px);
          /* The highlight is an accent BAR, not a fill. A solid
             --wa-action-color-info fill against its own on-colour measures
             4.55:1 in both wa2 themes with the accent at
             hsl(257deg 100% 66%), so it now clears the 4.5:1 AA floor for
             normal text. The bar is kept because it reads as a selection
             indicator, not because a fill would fail. As a non-text indicator
             (3:1 floor) it measures 3.95:1 / 4.21:1 / 4.55:1 against the
             dropdown background. */
          box-shadow: inset 3px 0 0 0 transparent;
        }
        agent-chat-panel .wa-slash-row.is-highlighted {
          background: var(--wa-dropdown-item-background-color-hover, transparent);
          box-shadow: inset 3px 0 0 0 var(--wa-action-color-info, #1a73e8);
        }
        agent-chat-panel .wa-slash-icon {
          display: inline-flex;
          align-items: center;
          flex: 0 0 auto;
        }
        agent-chat-panel .wa-slash-name {
          flex: 0 0 auto;
          white-space: nowrap;
          color: var(--wa-dropdown-item-text-color, #000000);
        }
        agent-chat-panel .wa-slash-row.is-highlighted .wa-slash-name {
          font-weight: bold;
        }
        agent-chat-panel .wa-slash-alias,
        agent-chat-panel .wa-slash-arg {
          flex: 0 0 auto;
          white-space: nowrap;
          font-size: var(--wa-font-size-s, 12px);
          color: var(--wa-label-color, #888888);
        }
        agent-chat-panel .wa-slash-desc {
          flex: 1 1 auto;
          min-width: 0;
          overflow: hidden;
          text-overflow: ellipsis;
          white-space: nowrap;
          font-size: var(--wa-font-size-s, 12px);
          color: var(--wa-label-color, #888888);
        }
        /* On the highlighted row the 10 % wash lifts the background, which drops
           --wa-label-color to 4.45:1 (wa1-dark) and 4.22:1 (wa2-light) —
           below AA. The secondary text switches to the full item text colour on
           that row only: measured 17.70:1 / 15.86:1 / 13.26:1. */
        agent-chat-panel .wa-slash-row.is-highlighted .wa-slash-alias,
        agent-chat-panel .wa-slash-row.is-highlighted .wa-slash-arg,
        agent-chat-panel .wa-slash-row.is-highlighted .wa-slash-desc {
          color: var(--wa-dropdown-item-text-color, #000000);
        }
        agent-chat-panel .wa-slash-legend {
          display: flex;
          align-items: center;
          flex-wrap: wrap;
          gap: var(--wa-padding-m, 8px);
          padding: var(--wa-padding-s, 4px) var(--wa-padding-m, 8px);
          border-top: 1px solid var(--wa-dropdown-border-color, #cccccc);
          font-size: var(--wa-font-size-s, 12px);
          color: var(--wa-label-color, #888888);
        }
        agent-chat-panel .wa-slash-legend-item {
          display: inline-flex;
          align-items: center;
          gap: var(--wa-padding-s, 4px);
        }
        agent-chat-panel .wa-slash-keys {
          margin-left: auto;
          /* Public Sans has no U+2191/U+2193 (verified 2026-09-05 with fontTools
             against apps/cat-store/vendor/public-sans/PublicSans-Regular.woff2).
             The token ends in a system-ui stack, so the browser draws the arrows
             from the system font. The fallback below applies only when the token
             is not declared. DejaVu Sans, Liberation Sans and FreeSans all cover them. */
          font-family: var(--wa-font-family, "Public Sans", "DejaVu Sans", "Liberation Sans", sans-serif);
        }
        agent-chat-panel .input-area .field {
          flex: 1;
          margin: 0;
        }
        agent-chat-panel .wa-thumb-strip {
          gap: var(--wa-padding-s, 0.25rem);
        }

        agent-chat-panel .wa-thumb-wrap img:hover {
          opacity: 0.85;
        }
${CONTEXT_GAUGE_CSS}${TODO_INDICATOR_CSS}${SCHEDULE_CLOCK_CSS}`;
