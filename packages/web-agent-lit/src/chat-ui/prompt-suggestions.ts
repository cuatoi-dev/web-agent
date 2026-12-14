import type { ChatSuggestion } from "./types.js";

/** The suggestion buttons an empty session shows: the first 3 entries whose
 *  `label` is a non-blank string, or none when the session has messages or a
 *  turn is running. */
export function visibleSuggestions(
  list: ChatSuggestion[] | undefined,
  state: { hasMessages: boolean; running: boolean },
): ChatSuggestion[] {
  if (state.hasMessages || state.running) return [];
  return (list ?? [])
    .filter((s) => typeof s?.label === "string" && s.label.trim() !== "")
    .slice(0, 3);
}

/** The text a suggestion click sends: the trimmed prompt when it is non-blank,
 *  otherwise the trimmed label. */
export function suggestionText(item: ChatSuggestion): string {
  return item.prompt?.trim() || item.label.trim();
}
