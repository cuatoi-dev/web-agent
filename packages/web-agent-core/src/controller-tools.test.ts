import { describe, it, expect } from "vitest";
import { toAvailableTools } from "./controller-tools.js";
import type { CustomToolDef } from "./tools/types.js";

function minimalDef(overrides: Partial<CustomToolDef> = {}): CustomToolDef {
  return {
    name: "sample_tool",
    description: "A sample tool.",
    inputSchema: { type: "object" },
    execute: () => Promise.resolve({ content: "ok" }),
    ...overrides,
  };
}

describe("toAvailableTools", () => {
  it("copies phrase, inProgressPhrase and phraseWraps from CustomToolDef", () => {
    const def = minimalDef({
      phrase: (_step, agent) => `${agent} did it`,
      inProgressPhrase: (agent) => `${agent} is doing it…`,
      phraseWraps: () => true,
    });
    const [result] = toAvailableTools([def]);
    expect(result.phrase).toBe(def.phrase);
    expect(result.inProgressPhrase).toBe(def.inProgressPhrase);
    expect(result.phraseWraps).toBe(def.phraseWraps);
  });

  it("leaves phraseWraps undefined when omitted", () => {
    const [result] = toAvailableTools([minimalDef()]);
    expect(result.phraseWraps).toBeUndefined();
  });

  it("copies icon from CustomToolDef", () => {
    const [withIcon] = toAvailableTools([minimalDef({ icon: "science" })]);
    expect(withIcon.icon).toBe("science");
    const [withoutIcon] = toAvailableTools([minimalDef()]);
    expect(withoutIcon.icon).toBeUndefined();
  });
});
