import type { SlotModel, SlotParts, WhisperDictationLabels } from "./types.js";

export const PROVIDER_ID = "whisper-dictation";

export const SLOT_CSS = `
  .wa-dictation-slot {
    display: none;
    align-items: center;
    gap: var(--wa-padding-m, 8px);
    padding: 0;
    margin: 0;
    font-family: var(--wa-font-family, sans-serif);
    font-size: 12.5px;
    color: var(--wa-text-color, #182835);
  }
  /* Inside the input box: no border and no fill while listening or
     transcribing, and the same left edge as the text field. */
  .wa-dictation-slot[data-state="listening"],
  .wa-dictation-slot[data-state="transcribing"] { display: flex; }
  /* The error keeps its error border, message and Retry. */
  .wa-dictation-slot[data-state="error"] {
    display: flex;
    background: var(--wa-input-background-color, #ffffff);
    border: 1px solid var(--wa-action-color-error, #c4122f);
    border-radius: var(--wa-border-radius-l, 8px);
    padding: var(--wa-padding-m, 8px) var(--wa-padding-l, 12px);
  }
  .wa-dictation-dot {
    width: 8px;
    height: 8px;
    border-radius: 50%;
    background: var(--wa-action-color-error, #c4122f);
    flex: none;
  }
  @media (prefers-reduced-motion: no-preference) {
    .wa-dictation-dot { animation: wa-dictation-blink 1.2s steps(2, jump-none) infinite; }
  }
  @keyframes wa-dictation-blink { 50% { opacity: 0.25; } }
  .wa-dictation-time {
    color: var(--wa-action-color-error, #c4122f);
    font-variant-numeric: tabular-nums;
  }
  .wa-dictation-status { color: var(--wa-label-color, #666666); }
  .wa-dictation-msg {
    flex: 1;
    color: var(--wa-action-color-error, #c4122f);
    font-weight: 600;
  }
  .wa-dictation-help {
    position: relative;
    width: 16px;
    height: 16px;
    border-radius: 50%;
    border: 1px solid var(--wa-label-color, #666666);
    color: var(--wa-label-color, #666666);
    font-size: 11px;
    display: inline-grid;
    place-items: center;
    cursor: help;
    flex: none;
  }
  .wa-dictation-tip {
    display: none;
    position: absolute;
    bottom: calc(100% + 6px);
    right: 0;
    width: 220px;
    background: var(--wa-text-color, #182835);
    color: var(--wa-input-background-color, #ffffff);
    padding: var(--wa-padding-s, 4px) var(--wa-padding-m, 8px);
    border-radius: var(--wa-border-radius-m, 4px);
    font-weight: 400;
    z-index: 5;
  }
  .wa-dictation-help:hover .wa-dictation-tip,
  .wa-dictation-help:focus .wa-dictation-tip { display: block; }
`;

/** Applied only while listening: the provider's own button turns red. */
export const LISTENING_BUTTON_CSS = `
  agent-chat-panel wa-icon-button[data-attachment-provider="${PROVIDER_ID}"] .wa-icon-btn {
    background: var(--wa-action-color-error, #c4122f);
    color: var(--wa-action-text-color-error, #ffffff);
  }
`;

export function createSlot(doc: Document, labels: WhisperDictationLabels, onRetry: () => void): SlotParts {
  const root = doc.createElement("div");
  root.className = "wa-dictation-slot";
  root.setAttribute("data-attachment-slot", PROVIDER_ID);
  root.setAttribute("role", "status");
  root.setAttribute("aria-live", "polite");
  root.setAttribute("data-state", "idle");
  const css = doc.createElement("style");
  css.textContent = SLOT_CSS;
  const buttonStyle = doc.createElement("style"); // LISTENING_BUTTON_CSS or ""
  const body = doc.createElement("div");
  body.style.display = "contents";
  root.append(css, buttonStyle, body);

  function render(m: SlotModel): void {
    root.setAttribute("data-state", m.state);
    buttonStyle.textContent = m.state === "listening" ? LISTENING_BUTTON_CSS : "";
    body.replaceChildren();
    if (m.state === "listening") {
      const dot = doc.createElement("span");
      dot.className = "wa-dictation-dot";
      dot.setAttribute("aria-hidden", "true");
      const time = doc.createElement("span");
      time.className = "wa-dictation-time";
      time.textContent = m.elapsed;
      const status = doc.createElement("span");
      status.className = "wa-dictation-status";
      status.textContent = m.loadingText ?? m.statusText;
      body.append(dot, time, status);
    } else if (m.state === "transcribing") {
      const status = doc.createElement("span");
      status.className = "wa-dictation-status";
      status.textContent = m.statusText;
      body.append(status);
    } else if (m.state === "error" && m.error) {
      const msg = doc.createElement("span");
      msg.className = "wa-dictation-msg";
      msg.textContent = m.error.message;
      body.append(msg);
      if (m.error.retry) {
        const retry = doc.createElement("wa-button") as HTMLElement & { label: string; variant: string };
        retry.className = "wa-dictation-retry";
        retry.label = labels.retry;
        retry.variant = "secondary";
        retry.addEventListener("press", (e) => {
          e.stopPropagation();
          onRetry();
        });
        body.append(retry);
      }
      const help = doc.createElement("span");
      help.className = "wa-dictation-help";
      help.tabIndex = 0;
      help.setAttribute("aria-label", labels.help);
      help.textContent = "?";
      const tip = doc.createElement("span");
      tip.className = "wa-dictation-tip";
      tip.setAttribute("role", "tooltip");
      tip.textContent = m.error.help;
      help.append(tip);
      body.append(help);
    }
  }
  return { root, buttonStyle, render };
}
