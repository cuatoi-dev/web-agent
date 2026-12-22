import { describe, it, expect } from "vitest";
import { assembleContext, convertToMessages } from "./context-assembly.js";
import { redactExpiredResultsInJournal } from "./context-redact.js";
import { ContextManager } from "./context-manager.js";
import { cloneJournal } from "./context-helpers.js";
import type { JournalEntry } from "./types.js";
import type { ContentPart, ModelMessage } from "../types.js";
import type { ContextConfig } from "../config.types.js";

const THINKING: ContentPart = { type: "thinking", thinking: "hmm", signature: "sig" };
const REDACTED_THINKING: ContentPart = { type: "redacted_thinking", data: "enc" };

function entry(msg: ModelMessage, overrides: Partial<JournalEntry["meta"]> = {}): JournalEntry {
  return {
    msg,
    meta: {
      turnId: "turn-1",
      stepNo: 1,
      kinds: [],
      chars: JSON.stringify(msg).length,
      createdAt: 0,
      ...overrides,
    },
  };
}

/** Case-1 journal: a `page_snapshot` expiry marks every later assistant entry
 *  that holds thinking, and nothing before the redacted result. */
function expiryJournal(): JournalEntry[] {
  return [
    entry({ role: "user", content: "turn 1" }, { stepNo: 0, userTurn: 1 }),
    entry({
      role: "assistant",
      content: [THINKING, { type: "tool-call", toolCallId: "c1", toolName: "page_snapshot", input: {} }],
    }, { userTurn: 1 }),
    entry({
      role: "tool",
      content: [{
        type: "tool-result", toolCallId: "c1", toolName: "page_snapshot",
        output: { type: "text", value: "snapshot one" },
      }],
    }, { userTurn: 1 }),
    entry({
      role: "assistant",
      content: [{ type: "thinking", thinking: "second", signature: "sig2" }, { type: "text", text: "first snapshot done" }],
    }, { userTurn: 1 }),
    entry({ role: "user", content: "turn 2" }, { stepNo: 0, userTurn: 2 }),
    entry({
      role: "assistant",
      content: [REDACTED_THINKING, { type: "tool-call", toolCallId: "c2", toolName: "page_snapshot", input: {} }],
    }, { userTurn: 2 }),
    entry({
      role: "tool",
      content: [{
        type: "tool-result", toolCallId: "c2", toolName: "page_snapshot",
        output: { type: "text", value: "snapshot two" },
      }],
    }, { userTurn: 2 }),
    entry({ role: "assistant", content: "done" }, { userTurn: 2 }),
    entry({
      role: "assistant",
      content: [{ type: "thinking", thinking: "after", signature: "sig3" }, { type: "text", text: "after second" }],
    }, { userTurn: 2 }),
  ];
}

/** Four turns, each assistant entry carrying a thinking part. Turn 3 also
 *  carries a `redacted_thinking` part. */
function fourTurnJournal(): JournalEntry[] {
  const journal: JournalEntry[] = [];
  for (let n = 1; n <= 4; n++) {
    journal.push(entry({ role: "user", content: `turn ${n}` }, { stepNo: 0, userTurn: n }));
    const parts: ContentPart[] = [
      { type: "thinking", thinking: `think ${n}`, signature: `sig${n}` },
      ...(n === 3 ? [REDACTED_THINKING] : []),
      { type: "text", text: `reply ${n}` },
    ];
    journal.push(entry({ role: "assistant", content: parts }, { userTurn: n }));
  }
  return journal;
}

describe("drop stale thinking", () => {
  it("expiry marks only later assistant entries that hold thinking", () => {
    const journal = expiryJournal();
    const redacted = redactExpiredResultsInJournal(journal, [{ name: "page_snapshot", ttl: 1 }]);

    expect(redacted).toBe(1);
    expect(journal[1].meta.thinkingStale).toBeUndefined();
    expect(journal[3].meta.thinkingStale).toBe(true);
    expect(journal[5].meta.thinkingStale).toBe(true);
    expect(journal[7].meta.thinkingStale).toBeUndefined();
    expect(journal[8].meta.thinkingStale).toBe(true);
  });

  it("picks the lowest index when multiple results expire in one call", () => {
    const journal: JournalEntry[] = [entry({ role: "user", content: "turn 1" }, { stepNo: 0 })];
    for (const n of [1, 2, 3]) {
      journal.push(entry({
        role: "assistant",
        content: [
          THINKING,
          { type: "tool-call", toolCallId: `c${n}`, toolName: "page_snapshot", input: {} },
        ],
      }));
      journal.push(entry({
        role: "tool",
        content: [{
          type: "tool-result", toolCallId: `c${n}`, toolName: "page_snapshot",
          output: { type: "text", value: `snapshot ${n}` },
        }],
      }));
      journal.push(entry({
        role: "assistant",
        content: [{ type: "thinking", thinking: `after ${n}`, signature: `sig${n}` }, { type: "text", text: `done ${n}` }],
      }));
    }
    // tool results land at 2, 5, 8; thinking assistants at 3, 6, 9.
    const redacted = redactExpiredResultsInJournal(journal, [{ name: "page_snapshot", ttl: 1 }]);

    expect(redacted).toBe(2);
    expect(journal[3].meta.thinkingStale).toBe(true);
    expect(journal[6].meta.thinkingStale).toBe(true);
    expect(journal[9].meta.thinkingStale).toBe(true);
  });

  it("second sweep is a no-op and preserves thinkingStale", () => {
    const journal = expiryJournal();
    const defs = [{ name: "page_snapshot", ttl: 1 }];
    redactExpiredResultsInJournal(journal, defs);
    const again = redactExpiredResultsInJournal(journal, defs);

    expect(again).toBe(0);
    expect(journal[3].meta.thinkingStale).toBe(true);
    expect(journal[5].meta.thinkingStale).toBe(true);
    expect(cloneJournal(journal)[3].meta.thinkingStale).toBe(true);
  });

  it("assembleContext strips thinking from marked entries and keeps thinking before the redacted result", () => {
    const journal = expiryJournal();
    redactExpiredResultsInJournal(journal, [{ name: "page_snapshot", ttl: 1 }]);
    const out = assembleContext(journal);

    const hasThinking = (m: ModelMessage) =>
      Array.isArray(m.content) &&
      m.content.some((p) => p.type === "thinking" || p.type === "redacted_thinking");

    expect(hasThinking(out[1])).toBe(true);
    expect(hasThinking(out[3])).toBe(false);
    expect(hasThinking(out[5])).toBe(false);
    expect(hasThinking(out[8])).toBe(false);

    expect(Array.isArray(out[3].content) && out[3].content.some((p) => p.type === "text" && p.text === "first snapshot done")).toBe(true);
    expect(Array.isArray(out[5].content) && out[5].content.some((p) => p.type === "tool-call" && p.toolCallId === "c2")).toBe(true);
    expect(Array.isArray(out[8].content) && out[8].content.some((p) => p.type === "text" && p.text === "after second")).toBe(true);
  });

  it("assembleContext with a tombstone drops thinking from the 2 kept turns and keeps thinking after the tombstone", () => {
    // Turns 1-3, then a tombstone, then turn 4.
    const journal = fourTurnJournal().slice(0, 6);
    journal.push(entry({ role: "user", content: "" }, { kinds: ["summary_stub"], tombstone: { summary: "S" } }));
    journal.push(entry({ role: "user", content: "turn 4" }, { stepNo: 0, userTurn: 4 }));
    journal.push(entry({
      role: "assistant",
      content: [{ type: "thinking", thinking: "think 4", signature: "sig4" }, { type: "text", text: "reply 4" }],
    }, { userTurn: 4 }));

    const out = assembleContext(journal);

    expect(out[0]).toEqual({ role: "user", content: "[conversation summary]\nS" });

    const hasThinking = (m: ModelMessage) =>
      Array.isArray(m.content) &&
      m.content.some((p) => p.type === "thinking" || p.type === "redacted_thinking");
    const textOf = (m: ModelMessage) =>
      Array.isArray(m.content)
        ? m.content.find((p) => p.type === "text")?.text
        : undefined;

    const replyTexts = out.map(textOf).filter((t): t is string => typeof t === "string");
    // Turn 1 is omitted; turns 2 and 3 are kept without thinking; turn 4 keeps its thinking.
    expect(replyTexts).not.toContain("reply 1");
    expect(replyTexts).toContain("reply 2");
    expect(replyTexts).toContain("reply 3");
    expect(replyTexts).toContain("reply 4");

    const turn2Reply = out.find((m) => textOf(m) === "reply 2")!;
    const turn3Reply = out.find((m) => textOf(m) === "reply 3")!;
    const turn4Reply = out.find((m) => textOf(m) === "reply 4")!;
    expect(hasThinking(turn2Reply)).toBe(false);
    expect(hasThinking(turn3Reply)).toBe(false);
    expect(hasThinking(turn4Reply)).toBe(true);
    expect((turn4Reply.content as ContentPart[])[0]).toEqual({
      type: "thinking", thinking: "think 4", signature: "sig4",
    });
  });

  it("assembleContext with no redaction and no tombstone returns deeply equal messages", () => {
    const journal: JournalEntry[] = [
      entry({ role: "user", content: "hi" }, { stepNo: 0 }),
      entry({
        role: "assistant",
        content: [
          THINKING,
          REDACTED_THINKING,
          { type: "tool-call", toolCallId: "c1", toolName: "other_tool", input: {} },
        ],
      }),
      entry({
        role: "tool",
        content: [{
          type: "tool-result", toolCallId: "c1", toolName: "other_tool",
          output: { type: "text", value: "result" },
        }],
      }),
      entry({
        role: "assistant",
        content: [{ type: "thinking", thinking: "second", signature: "sig2" }, { type: "text", text: "ok" }],
      }),
    ];

    expect(redactExpiredResultsInJournal(journal, [{ name: "unrelated", ttl: 1 }])).toBe(0);
    const out = assembleContext(journal);

    expect(out).toEqual(journal.map((e) => e.msg));
    for (let i = 0; i < journal.length; i++) {
      expect(out[i]).toBe(journal[i].msg);
    }
  });

  it("assistant message made only of thinking parts becomes one (No visible reply.) text part", () => {
    const thinkingOnly = [entry({ role: "assistant", content: [{ type: "thinking", thinking: "hmm", signature: "sig" }] })];
    const viaFlag = convertToMessages(thinkingOnly, true);
    expect(viaFlag[0].content).toEqual([{ type: "text", text: "(No visible reply.)" }]);

    const redactedOnly = [entry(
      { role: "assistant", content: [{ type: "redacted_thinking", data: "enc" }] },
      { thinkingStale: true },
    )];
    const viaStale = convertToMessages(redactedOnly);
    expect(viaStale[0].content).toEqual([{ type: "text", text: "(No visible reply.)" }]);
  });

  it("assembleContext never mutates journal msg objects or their content", () => {
    const journal = fourTurnJournal();
    journal[journal.length - 1].meta.thinkingStale = true;
    journal.push(entry({ role: "user", content: "" }, { kinds: ["summary_stub"], tombstone: { summary: "S" } }));
    journal.push(entry({ role: "user", content: "turn 5" }, { stepNo: 0 }));
    journal.push(entry({
      role: "assistant",
      content: [{ type: "thinking", thinking: "t5", signature: "s5" }, { type: "text", text: "reply 5" }],
    }));

    const origMsgs = journal.map((e) => e.msg);
    const origSnap = JSON.stringify(journal.map((e) => e.msg));

    assembleContext(journal);

    for (let i = 0; i < journal.length; i++) {
      expect(journal[i].msg).toBe(origMsgs[i]);
    }
    expect(JSON.stringify(journal.map((e) => e.msg))).toBe(origSnap);
  });

  it("ContextManager.compose() in assert mode passes after expiry and compaction with thinking", () => {
    const cfg: ContextConfig = {
      kTurnsVerbatim: 3,
      contextLength: 6000,
      autoCompactPercent: 0.9,
      charsPerToken: 4,
      jsonOverhead: 1.15,
      compactionMaxTokens: 100,
      mode: "assert",
    };
    const cm = new ContextManager(cfg);
    for (let n = 1; n <= 3; n++) {
      cm.appendUser({ role: "user", content: `turn ${n}` });
      cm.recordStep([
        {
          role: "assistant",
          content: [
            THINKING,
            { type: "tool-call", toolCallId: `c${n}`, toolName: "page_snapshot", input: {} },
          ],
        },
        {
          role: "tool",
          content: [{
            type: "tool-result", toolCallId: `c${n}`, toolName: "page_snapshot",
            output: { type: "text", value: `snapshot ${n}` },
          }],
        },
      ]);
      cm.recordStep([
        {
          role: "assistant",
          content: [{ type: "thinking", thinking: `done ${n}`, signature: `sig${n}` }, { type: "text", text: `reply ${n}` }],
        },
      ]);
      cm.commitTurn();
    }

    expect(cm.redactExpiredResults([{ name: "page_snapshot", ttl: 1 }])).toBe(2);
    const hasThinking = (m: ModelMessage) =>
      Array.isArray(m.content) &&
      m.content.some((p) => p.type === "thinking" || p.type === "redacted_thinking");

    const afterExpiry = cm.compose();
    expect(afterExpiry[1]).toBeDefined();
    expect(hasThinking(afterExpiry[0])).toBe(false);
    // Every assistant message after the first redacted result has no thinking;
    // the very first assistant message (before the redacted result) keeps it.
    expect(hasThinking(afterExpiry[1])).toBe(true);
    for (let i = 2; i < afterExpiry.length; i++) {
      if (afterExpiry[i].role === "assistant") expect(hasThinking(afterExpiry[i])).toBe(false);
    }

    cm.appendTombstone("S");
    cm.appendUser({ role: "user", content: "turn 4" });
    cm.recordStep([
      {
        role: "assistant",
        content: [{ type: "thinking", thinking: "turn4 think", signature: "sig-t4" }, { type: "text", text: "reply 4" }],
      },
    ]);
    cm.commitTurn();

    const afterCompact = cm.compose();
    const reply4 = afterCompact.find(
      (m) => Array.isArray(m.content) && m.content.some((p) => p.type === "text" && p.text === "reply 4"),
    )!;
    expect(hasThinking(reply4)).toBe(true);
    // Kept window (turns 2 and 3) has no thinking parts.
    const keptIndex = afterCompact.indexOf(reply4);
    for (let i = 1; i < keptIndex; i++) {
      if (afterCompact[i].role === "assistant") expect(hasThinking(afterCompact[i])).toBe(false);
    }
  });
});
