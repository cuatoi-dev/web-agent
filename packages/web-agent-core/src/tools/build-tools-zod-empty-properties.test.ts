import { describe, it, expect, vi } from "vitest";

vi.mock("zod/v4/core", async (importOriginal) => {
  const actual = await importOriginal<typeof import("zod/v4/core")>();
  return {
    ...actual,
    toJSONSchema: () => ({ type: "object", properties: {} }),
  };
});

import type { ToolContext, CustomToolDef } from "./build-tools.js";

// Imported after the mock so build-tools.ts receives the mocked converter.
const { buildTools, ConfigError } = await import("./build-tools.js");
const { z } = await import("zod/v4");

function mockCtx(): ToolContext {
  return {
    app: { appName: "test" },
    signal: new AbortController().signal,
  };
}

describe("buildTools Zod conversion guard", () => {
  it("throws ConfigError naming the tool when a declared object schema converts to empty properties", () => {
    const ctx = mockCtx();
    const def: CustomToolDef = {
      name: "price_tool",
      description: "price",
      inputSchema: z.object({ category: z.string() }).strict() as never,
      execute: () => Promise.resolve({ content: "ok" }),
    };
    expect(() => buildTools(ctx, [def])).toThrow(ConfigError);
    expect(() => buildTools(ctx, [def])).toThrow(
      'tool "price_tool": its Zod schema could not be converted; the model would see no parameters',
    );
  });
});
