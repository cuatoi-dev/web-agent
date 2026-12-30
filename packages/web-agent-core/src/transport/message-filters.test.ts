import { describe, it, expect } from "vitest";
import { dropEmptyAssistantMessages, dropRejectedThinking, thinkingBlockKey } from "./message-filters.js";
import type { ModelMessage } from "../types.js";

const user = (text: string): ModelMessage => ({ role: "user", content: text });

describe("dropEmptyAssistantMessages", () => {
  it("drops an assistant message with an empty content array", () => {
    const out = dropEmptyAssistantMessages([
      user("hi"),
      { role: "assistant", content: [] },
      user("still there?"),
    ]);
    expect(out).toHaveLength(2);
    expect(out.every((m) => m.role === "user")).toBe(true);
  });

  it("drops an assistant message with an empty string content", () => {
    const out = dropEmptyAssistantMessages([{ role: "assistant", content: "" }]);
    expect(out).toHaveLength(0);
  });

  it("keeps an assistant message with any content", () => {
    const msgs: ModelMessage[] = [
      { role: "assistant", content: [{ type: "text", text: "hi" }] },
      { role: "assistant", content: [{ type: "tool-call", toolCallId: "t1", toolName: "n", input: {} }] },
      { role: "assistant", content: [{ type: "thinking", thinking: "hmm", signature: "s" }] },
      { role: "assistant", content: "plain string" },
    ];
    expect(dropEmptyAssistantMessages(msgs)).toHaveLength(4);
  });

  it("never drops a user or tool message, even an empty one", () => {
    const msgs: ModelMessage[] = [
      { role: "user", content: [] },
      { role: "tool", content: [] },
    ];
    expect(dropEmptyAssistantMessages(msgs)).toHaveLength(2);
  });

  it("returns the messages in their original order", () => {
    const msgs: ModelMessage[] = [
      user("one"),
      { role: "assistant", content: [] },
      user("two"),
      { role: "assistant", content: "three" },
      user("four"),
    ];
    const out = dropEmptyAssistantMessages(msgs);
    expect(out.map((m) => (typeof m.content === "string" ? m.content : JSON.stringify(m.content)))).toEqual([
      "one",
      "two",
      "three",
      "four",
    ]);
  });
});

describe("thinkingBlockKey", () => {
  it("builds stable keys for thinking and redacted_thinking blocks", () => {
    expect(thinkingBlockKey({ type: "thinking", signature: "sig-1" })).toBe("thinking:sig-1");
    expect(thinkingBlockKey({ type: "thinking" })).toBe("thinking:");
    expect(thinkingBlockKey({ type: "redacted_thinking", data: "enc-1" })).toBe("redacted_thinking:enc-1");
  });
});

describe("dropRejectedThinking", () => {
  it("returns the input unchanged when droppedThinking is undefined or empty", () => {
    const msgs: ModelMessage[] = [
      user("hi"),
      {
        role: "assistant",
        content: [
          { type: "thinking", thinking: "hmm", signature: "sig-1" },
          { type: "text", text: "ok" },
        ],
      },
    ];
    expect(dropRejectedThinking(msgs, undefined)).toBe(msgs);
    expect(dropRejectedThinking(msgs, new Set())).toBe(msgs);
  });

  it("drops matching thinking and redacted_thinking blocks and keeps all other parts", () => {
    const msgs: ModelMessage[] = [
      {
        role: "assistant",
        content: [
          { type: "thinking", thinking: "drop me", signature: "sig-1" },
          { type: "redacted_thinking", data: "enc-1" },
          { type: "thinking", thinking: "keep me", signature: "sig-2" },
          { type: "text", text: "keep" },
          { type: "tool-call", toolCallId: "t1", toolName: "probe", input: {} },
        ],
      },
    ];
    const dropped = new Set(["thinking:sig-1", "redacted_thinking:enc-1"]);
    const out = dropRejectedThinking(msgs, dropped);
    expect(out[0]).toEqual({
      role: "assistant",
      content: [
        { type: "thinking", thinking: "keep me", signature: "sig-2" },
        { type: "text", text: "keep" },
        { type: "tool-call", toolCallId: "t1", toolName: "probe", input: {} },
      ],
    });
    expect(msgs[0].content).toHaveLength(5);
  });

  it("returns an assistant message with an empty array when all its parts are dropped", () => {
    const msgs: ModelMessage[] = [
      {
        role: "assistant",
        content: [{ type: "thinking", thinking: "only", signature: "sig-1" }],
      },
    ];
    const out = dropRejectedThinking(msgs, new Set(["thinking:sig-1"]));
    expect(out).toEqual([{ role: "assistant", content: [] }]);
  });

  it("passes string-content, user, and tool messages through unchanged", () => {
    const userMsg: ModelMessage = { role: "user", content: [{ type: "text", text: "u" }] };
    const toolMsg: ModelMessage = { role: "tool", content: [] };
    const strMsg: ModelMessage = { role: "assistant", content: "plain" };
    const msgs: ModelMessage[] = [userMsg, strMsg, toolMsg];
    const out = dropRejectedThinking(msgs, new Set(["thinking:sig-1"]));
    expect(out[0]).toBe(userMsg);
    expect(out[1]).toBe(strMsg);
    expect(out[2]).toBe(toolMsg);
  });
});
