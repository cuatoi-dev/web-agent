import type { ChatSuggestion } from "./types.js";

/** The suggestion buttons an empty session shows: the first 3 entries whose
 *  `label` is a non-blank string. None when the session has messages, a turn
 *  is running, `composerEmpty` is false (the input box holds any text, a space
 *  included) or `providerBusy` is true. Leaving out `composerEmpty` and
 *  `providerBusy` gives the same result as when only the first two existed. */
export function visibleSuggestions(
  list: ChatSuggestion[] | undefined,
  state: {
    hasMessages: boolean;
    running: boolean;
    composerEmpty?: boolean;
    providerBusy?: boolean;
  },
): ChatSuggestion[] {
  if (state.hasMessages || state.running) return [];
  if (state.composerEmpty === false || state.providerBusy === true) return [];
  return (list ?? [])
    .filter((s) => typeof s?.label === "string" && s.label.trim() !== "")
    .slice(0, 3);
}

/** True when an attachment provider's slot root shows something. A root
 *  without `data-attachment-slot` is always shown as a fixed part of the input
 *  box, so it does not move the suggestions and returns `false`. Any other
 *  root shows when a direct child that is not a `<style>` or an `<input>` is
 *  not empty, by the same test the composer CSS uses to hide an empty slot
 *  (`chat-panel-composer-css.ts`). Not empty means it has an element child or a
 *  text node with text, as in CSS `:empty`. */
export function slotShowsContent(root: HTMLElement | null | undefined): boolean {
  if (!root) return false;
  if (!root.hasAttribute("data-attachment-slot")) return false;
  for (const child of Array.from(root.children)) {
    if (child.tagName === "STYLE" || child.tagName === "INPUT") continue;
    for (const node of Array.from(child.childNodes)) {
      if (node.nodeType === 1) return true;
      if (node.nodeType === 3 && (node.nodeValue ?? "").length > 0) return true;
    }
  }
  return false;
}

/** The text a suggestion click sends: the trimmed prompt when it is non-blank,
 *  otherwise the trimmed label. */
export function suggestionText(item: ChatSuggestion): string {
  return item.prompt?.trim() || item.label.trim();
}
