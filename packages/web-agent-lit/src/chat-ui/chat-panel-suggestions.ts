import { html } from "../ui/template.js";
import { ChatPanelWindow } from "./chat-panel-window.js";
import { suggestionText, visibleSuggestions } from "./prompt-suggestions.js";
import type { ChatSuggestion } from "./types.js";

/** The empty-session prompt suggestions: which buttons show, the click that
 *  sends one, and the template block. */
export abstract class ChatPanelSuggestions extends ChatPanelWindow {
  protected _shownSuggestions(): ChatSuggestion[] {
    return visibleSuggestions(this._suggestions, {
      hasMessages: this._visibleMessages().length > 0,
      running: this.running,
    });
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
