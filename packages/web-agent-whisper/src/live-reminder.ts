import type { PostToolPayload, PostToolResult } from "@cuatoi/web-agent-core";
import { LIVE_REMINDER_TEXT } from "./labels.js";

/** Tool calls other than `say` after which Live reminds the model to speak. */
export const LIVE_REMINDER_AFTER = 4;

/**
 * Counts the tool calls of a turn since the last `say`. At the 4th one it adds
 * LIVE_REMINDER_TEXT to that tool's result, for the model only. `active` is true
 * while Live runs with instructions and the voice is on.
 */
export function createLiveReminder(active: () => boolean): {
  reset(): void;
  onPostTool(payload: PostToolPayload): PostToolResult | undefined;
} {
  let count = 0;
  return {
    reset() {
      count = 0;
    },
    onPostTool({ name, outcome }) {
      if (name === "say" || !active()) {
        count = 0;
        return undefined;
      }
      count += 1;
      // A failed tool keeps the count, so the next result that works gets the line.
      if (count < LIVE_REMINDER_AFTER || outcome.isError === true) return undefined;
      count = 0;
      return { outcome: { ...outcome, content: `${outcome.content}\n\n${LIVE_REMINDER_TEXT}` } };
    },
  };
}
