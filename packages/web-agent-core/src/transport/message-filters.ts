import type { ModelMessage } from "../types.js";

/**
 * Drop assistant messages that carry no content.
 *
 * An empty `end_turn` is a completed turn and is no longer retried
 * (`middleware.ts` `isEmptyResult`), so `loop/agent.ts` journals
 * `{ role: "assistant", content: [] }` for it. Sending that back on the next
 * request asks the model to continue from a turn that says nothing — the
 * shape the empty response was observed with on 2026-09-09.
 *
 * The message stays in the journal and in `compose()`, so the transcript and
 * the `user → assistant → user` invariant (`context-validate.ts` I2) are
 * unchanged. Only the wire request drops it. Two consecutive user messages
 * are legal on this gateway — Anthropic combines consecutive same-role turns
 * (verified against the live endpoint 2026-09-04, `context-validate.ts:22-25`).
 */
export function dropEmptyAssistantMessages(messages: ModelMessage[]): ModelMessage[] {
  return messages.filter(
    (m) =>
      m.role !== "assistant" ||
      (typeof m.content === "string" ? m.content.length > 0 : m.content.length > 0),
  );
}

/** Stable key for one thinking block. A `thinking` block carries a signature;
 *  a `redacted_thinking` block carries `data` and no signature. Both the
 *  model-part filter and the wire-level collector in anthropic-provider.ts use
 *  this function, so their keys always match. */
export function thinkingBlockKey(
  block:
    | { type: "thinking"; signature?: string }
    | { type: "redacted_thinking"; data: string },
): string {
  return block.type === "thinking"
    ? `thinking:${block.signature ?? ""}`
    : `redacted_thinking:${block.data}`;
}

/** Leave out every thinking and redacted_thinking part whose key is in
 *  `droppedThinking`. Never mutates the input messages: a changed message is a
 *  new object with a new content array. An assistant message whose parts are
 *  all dropped comes back with an empty content array, so
 *  `dropEmptyAssistantMessages` removes it from the wire request. */
export function dropRejectedThinking(
  messages: ModelMessage[],
  droppedThinking?: ReadonlySet<string>,
): ModelMessage[] {
  if (!droppedThinking || droppedThinking.size === 0) return messages;
  const out: ModelMessage[] = [];
  for (const msg of messages) {
    if (msg.role !== "assistant" || typeof msg.content === "string") {
      out.push(msg);
      continue;
    }
    const kept = msg.content.filter(
      (part) =>
        (part.type !== "thinking" && part.type !== "redacted_thinking") ||
        !droppedThinking.has(thinkingBlockKey(part)),
    );
    out.push(kept.length === msg.content.length ? msg : { ...msg, content: kept });
  }
  return out;
}
