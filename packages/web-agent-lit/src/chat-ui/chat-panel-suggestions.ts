import { html } from "../ui/template.js";
import { ChatPanelWindow } from "./chat-panel-window.js";
import { suggestionText, visibleSuggestions } from "./prompt-suggestions.js";
import type { ChatSuggestion } from "./types.js";

/** The empty-session prompt suggestions: which buttons show, the click that
 *  sends one, and the template block. They show only while the input box is
 *  empty and no provider is busy in it, so they never move when the box grows. */
export abstract class ChatPanelSuggestions extends ChatPanelWindow {
  /** Hidden while the chat has messages, a turn runs, the input box holds any
   *  text, or a provider is busy in the box. They come back in the same place
   *  when all of these are false again. The provider check calls each
   *  provider's `view()` and `slot()`, so it runs only when every cheaper rule
   *  still allows the buttons. */
  protected _shownSuggestions(): ChatSuggestion[] {
    const hasMessages = this._visibleMessages().length > 0;
    const running = this.running;
    const composerEmpty = this._composerValue.length === 0;
    const providerBusy =
      !hasMessages && !running && composerEmpty && (this._suggestions?.length ?? 0) > 0
        ? this._providersBusy()
        : false;
    return visibleSuggestions(this._suggestions, { hasMessages, running, composerEmpty, providerBusy });
  }

  /** Sends the suggestion at once through `send()`, the same path a typed
   *  message uses, so a slash-command suggestion runs as a command. */
  protected _onSuggestionClick(item: ChatSuggestion): void {
    void this.send(suggestionText(item));
  }

  protected _renderSuggestions() {
    const list = this._shownSuggestions();
    if (list.length === 0) return "";
    return html`
      <div class="suggestions">
        ${list.map(
          (item, i) => html`
            <wa-button
              class="suggestion"
              data-index=${i}
              variant="secondary"
              .label=${item.label.trim()}
              @press=${() => this._onSuggestionClick(item)}
            ></wa-button>
          `,
        )}
      </div>
    `;
  }
}
