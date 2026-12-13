// The shared notice renderer and the tool-source failure notices. Split out
// of chat-panel-window.ts to keep that file under the 500-line cap
// (eslint.config.mjs max-lines); it sits below ChatPanelWindow in the class
// chain, so both render methods read the same panel state.
import { html, nothing } from "../ui/template.js";
import { ChatPanelComposer } from "./chat-panel-composer.js";

/** Notice rendering: the one `.wa-notice` element and the tool-source slot. */
export abstract class ChatPanelNotices extends ChatPanelComposer {

  /** The one notice renderer — an assistant message that happens to be red,
   *  not a container: transparent background, no border, no radius, vertical
   *  padding only (same rule set as `.assistant`, message-view-styles.ts:46-55). Retry
   *  renders only when the failure is retryable — absent from the DOM on a
   *  terminal error, not present-and-disabled. Both actions are real
   *  `<button>`s: accessible name, keyboard reachable, visible focus ring.
   *
   *  `tone` also selects the ARIA contract, because the same element is
   *  reused as a turn progresses from retrying to failed. `status`/`polite`
   *  while it is still working — an `alert` on every retry attempt is too
   *  loud — and `alert` once the attempts are gone. The element is never
   *  swapped, so the transcript does not shift under the reader. */
  protected _renderNotice(spec: {
    tone: "error" | "progress" | "info";
    message: string;
    retryable: boolean;
    dots?: { attempt: number; maxRetries: number };
    onRetry?: () => void;
    onDismiss?: () => void;
  }) {
    const progress = spec.tone === "progress";
    // `info` is a completed turn that carried no reply. It is not an
    // alert, and it carries no icon — every candidate glyph risks an
    // emoji-presentation or tofu render in a host font, and the sentence
    // already carries the whole meaning, so nothing depends on the icon or
    // on colour.
    const isError = spec.tone === "error";
    return html`
      <div
        class="wa-notice"
        data-tone=${spec.tone}
        role=${isError ? "alert" : "status"}
        aria-live=${isError ? nothing : "polite"}
      >
        ${spec.tone === "info"
          ? nothing
          : html`<span class="wa-notice-icon" aria-hidden="true">${progress ? "↻" : "⚠"}</span>`}
        <span class="wa-notice-msg">
          ${spec.message}
          ${spec.dots
            ? html`<span class="wa-notice-dots" aria-hidden="true"
                >${Array.from(
                  { length: spec.dots.maxRetries },
                  (_, i) =>
                    html`<span
                      class="wa-notice-dot"
                      ?data-filled=${i < spec.dots!.attempt}
                    ></span>`
                )}</span
              >`
            : ""}
          ${spec.retryable || spec.onDismiss
            ? html`
                <span class="wa-notice-actions">
                  ${spec.retryable && spec.onRetry
                    ? html`<button
                        class="wa-notice-action wa-notice-retry"
                        ?disabled=${this.running}
                        @click=${spec.onRetry}
                      >Retry</button>`
                    : ""}
                  ${spec.retryable && spec.onRetry && spec.onDismiss
                    ? html`<span class="wa-notice-sep" aria-hidden="true">·</span>`
                    : ""}
                  ${spec.onDismiss
                    ? html`<button
                        class="wa-notice-action wa-notice-dismiss"
                        aria-label="Dismiss"
                        @click=${spec.onDismiss}
                      >Dismiss</button>`
                    : ""}
                </span>
              `
            : ""}
        </span>
      </div>
    `;
  }

  /** The tool-source notices: one per optional tool provider that failed to
   *  load. They sit in their own slot ABOVE `.messages-list` (chat-panel.ts),
   *  so they do not scroll with the messages, and they are independent of the
   *  exclusive failure slot drawn by `_renderFailedTurnAffordance()`. Error
   *  tone, no Retry (a retry needs a new session), Dismiss by object identity.
   *  Returns `nothing` when there is nothing to show, so a host with no
   *  failing provider renders no extra element. */
  protected _renderToolSourceNotices() {
    const visible = this.toolSourceFailures.filter(
      (f) => !this._dismissedSourceFailures.has(f),
    );
    if (visible.length === 0) return nothing;
    return html`
      <div class="wa-source-notices">
        ${visible.map((f) =>
          this._renderNotice({
            tone: "error",
            message:
              (f.label ?? `Tool source "${f.name}"`) +
              " is unavailable: " +
              f.message +
              ". Its tools are off for this session.",
            retryable: false,
            onDismiss: () => {
              this._dismissedSourceFailures.add(f);
              this._dismissalRevision++;
              this.requestUpdate();
            },
          })
        )}
      </div>
    `;
  }
}
