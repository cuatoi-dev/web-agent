import { describe, it, expect } from "vitest";
import { ContextManager } from "@cuatoi/web-agent-core";
import { AgentChatPanel } from "./chat-panel.js";

/** `ChatPanelState.usage` reads `_state?.contextWindow?.total`, so before the
 *  first state arrives it falls back to a second copy of the default window.
 *  That copy must equal what core applies when the host sets no `context`.
 *  `new ContextManager()` takes `DEFAULT_CONTEXT_CONFIG`, so `getUsage().max`
 *  is core's default: comparing the two values catches the copies drifting
 *  apart without pasting the number into the test. */
describe("ChatPanelState.usage before the first state", () => {
  it("uses core's default context window as the meter maximum", () => {
    const panel = new AgentChatPanel();

    expect(panel.usage.max).toBe(new ContextManager().getUsage().max);
    expect(panel.usage.tokens).toBe(0);
    expect(panel.usage.percent).toBe(0);
  });
});
