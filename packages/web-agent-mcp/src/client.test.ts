import { describe, it, expect, vi } from "vitest";
import {
  sanitizeServerName,
  resolveMcpServerUrl,
  formatMcpContent,
  mapMcpToolToCustomToolDef,
  connectMcpClient,
  skipOutputValidation,
} from "./client.js";
import { buildTools, type ToolContext } from "@cuatoi/web-agent-core";

function makeMockMcpFetch(
  tools: Array<Record<string, unknown>>,
  callToolResult: Record<string, unknown>,
): { fetch: typeof fetch; capturedHeaders: Headers[] } {
  const capturedHeaders: Headers[] = [];

  const mockFetch = (
    input: RequestInfo | URL,
    init?: RequestInit,
  ): Promise<Response> => {
    const headers =
      init?.headers !== undefined
        ? new Headers(init.headers)
        : input instanceof Request
          ? input.headers
          : new Headers();
    capturedHeaders.push(headers);

    const rawBody = init?.body;
    const message =
      typeof rawBody === "string"
        ? (JSON.parse(rawBody) as { id?: unknown; method?: string })
        : undefined;

    const jsonResponse = (body: unknown): Response =>
      new Response(JSON.stringify(body), {
        status: 200,
        headers: { "content-type": "application/json" },
      });

    switch (message?.method) {
      case "initialize":
        return Promise.resolve(jsonResponse({
          jsonrpc: "2.0",
          id: message.id,
          result: {
            protocolVersion: "2025-11-25",
            capabilities: { tools: {} },
            serverInfo: { name: "mock", version: "0.0.1" },
          },
        }));
      case "notifications/initialized":
        return Promise.resolve(new Response(null, { status: 202 }));
      case "tools/list":
        return Promise.resolve(
          jsonResponse({ jsonrpc: "2.0", id: message.id, result: { tools } }),
        );
      case "tools/call":
        return Promise.resolve(
          jsonResponse({
            jsonrpc: "2.0",
            id: message.id,
            result: callToolResult,
          }),
        );
      default:
        return Promise.resolve(new Response(null, { status: 404 }));
    }
  };

  return { fetch: mockFetch, capturedHeaders };
}

const simpleTool = {
  name: "echo",
  description: "Echo",
  inputSchema: { type: "object", properties: {} },
};

describe("MCP client module", () => {
  describe("sanitizeServerName", () => {
    it("sanitizes special characters to underscores", () => {
      expect(sanitizeServerName("cat-store")).toBe("cat_store");
      expect(sanitizeServerName("my.server!v1")).toBe("my_server_v1");
      expect(sanitizeServerName("")).toBe("mcp");
    });
  });

  describe("resolveMcpServerUrl", () => {
    it("keeps absolute HTTP/HTTPS URLs intact", () => {
      expect(resolveMcpServerUrl("http://localhost:28780/cat-store/mcp")).toBe(
        "http://localhost:28780/cat-store/mcp",
      );
      expect(resolveMcpServerUrl("https://example.com/mcp")).toBe("https://example.com/mcp");
    });

    it("resolves relative path against specified base URL", () => {
      expect(resolveMcpServerUrl("/cat-store/mcp", "http://localhost:28780/app/")).toBe(
        "http://localhost:28780/cat-store/mcp",
      );
    });
  });

  describe("formatMcpContent", () => {
    it("formats text content blocks", () => {
      expect(
        formatMcpContent([
          { type: "text", text: "Hello" },
          { type: "text", text: "World" },
        ]),
      ).toEqual({
        text: "Hello\nWorld",
        images: [],
      });
    });

    it("returns empty text and empty images for empty or undefined content", () => {
      expect(formatMcpContent([])).toEqual({ text: "", images: [] });
      expect(formatMcpContent(undefined)).toEqual({ text: "", images: [] });
    });

    it("extracts valid image blocks as ToolImage records with data URLs", () => {
      const result = formatMcpContent([
        { type: "image", data: "AAAA", mimeType: "image/png" },
        { type: "image", data: "BBBB", mimeType: "image/jpeg" },
      ]);
      expect(result).toEqual({
        text: "",
        images: [
          { dataUrl: "data:image/png;base64,AAAA", mediaType: "image/png" },
          { dataUrl: "data:image/jpeg;base64,BBBB", mediaType: "image/jpeg" },
        ],
      });
    });

    it("handles mixed text and image blocks preserving order", () => {
      const result = formatMcpContent([
        { type: "text", text: "Two charts for Q3." },
        { type: "image", data: "CCCC", mimeType: "image/png" },
      ]);
      expect(result).toEqual({
        text: "Two charts for Q3.",
        images: [{ dataUrl: "data:image/png;base64,CCCC", mediaType: "image/png" }],
      });
    });

    it("skips image blocks with missing data, empty data, or non-image MIME type", () => {
      const result = formatMcpContent([
        { type: "image", data: "", mimeType: "image/png" },
        { type: "image", mimeType: "image/png" },
        { type: "image", data: "DDDD", mimeType: "application/pdf" },
        { type: "image", data: "EEEE", mimeType: "text/plain" },
        { type: "image", data: 123 as unknown as string, mimeType: "image/png" },
        { type: "text", text: "Valid text." },
      ]);
      expect(result).toEqual({
        text: "Valid text.",
        images: [],
      });
    });

    it("ignores non-text and non-image blocks like audio and resource", () => {
      const result = formatMcpContent([
        { type: "audio", data: "FFFF", mimeType: "audio/mp3" },
        { type: "resource", uri: "https://example.com/test.txt" },
        { type: "text", text: "Kept text." },
      ]);
      expect(result).toEqual({
        text: "Kept text.",
        images: [],
      });
    });

    it("preserves valid blocks alongside invalid images", () => {
      const result = formatMcpContent([
        { type: "image", data: "missing-mime" },
        { type: "image", mimeType: "image/png" },
        { type: "image", data: "first", mimeType: "image/png" },
        { type: "text", text: "  Kept text.  " },
        { type: "image", data: "wrong-mime", mimeType: "application/pdf" },
        { type: "image", data: "second", mimeType: "image/jpeg" },
      ]);
      expect(result.text).toBe("Kept text.");
      expect(result.images).toEqual([
        { dataUrl: "data:image/png;base64,first", mediaType: "image/png" },
        { dataUrl: "data:image/jpeg;base64,second", mediaType: "image/jpeg" },
      ]);
    });
  });

  describe("mapMcpToolToCustomToolDef", () => {
    it("prefixes tool name with server name", () => {
      const mockCallTool = vi.fn().mockResolvedValue({ content: [{ type: "text", text: "ok" }] });
      const def = mapMcpToolToCustomToolDef(
        "cat-store",
        { name: "place_order", description: "Place an order" },
        mockCallTool,
      );

      expect(def.name).toBe("cat_store_place_order");
      expect(def.description).toBe("Place an order");
    });

    it("executes callTool with passed arguments and returns ToolOutcome", async () => {
      const mockCallTool = vi.fn().mockResolvedValue({
        content: [{ type: "text", text: '{"id":"ORD-100"}' }],
        isError: false,
      });
      const def = mapMcpToolToCustomToolDef("cat-store", { name: "place_order" }, mockCallTool);

      const outcome = await def.execute({ items: "Cat food" }, {} as ToolContext);

      expect(mockCallTool).toHaveBeenCalledWith({ items: "Cat food" });
      expect(outcome.content).toBe('{"id":"ORD-100"}');
      expect(outcome.isError).toBe(false);
    });

    it("includes images in ToolOutcome when MCP tool returns image blocks", async () => {
      const mockCallTool = vi.fn().mockResolvedValue({
        content: [
          { type: "text", text: "Chart output" },
          { type: "image", data: "PNGDATA", mimeType: "image/png" },
        ],
        isError: false,
      });
      const def = mapMcpToolToCustomToolDef("cat-store", { name: "get_chart" }, mockCallTool);
      const outcome = await def.execute({}, {} as ToolContext);

      expect(outcome.content).toBe("Chart output");
      expect(outcome.isError).toBe(false);
      expect(outcome.images).toEqual([
        { dataUrl: "data:image/png;base64,PNGDATA", mediaType: "image/png" },
      ]);
    });

    it("omits images property from ToolOutcome when MCP tool returns text only", async () => {
      const mockCallTool = vi.fn().mockResolvedValue({
        content: [{ type: "text", text: "Plain text" }],
        isError: false,
      });
      const def = mapMcpToolToCustomToolDef("cat-store", { name: "plain" }, mockCallTool);
      const outcome = await def.execute({}, {} as ToolContext);

      expect(outcome.content).toBe("Plain text");
      expect(outcome.images).toBeUndefined();
    });

    it("returns empty text and images for an image-only MCP result", async () => {
      const callTool = vi.fn().mockResolvedValue({
        content: [{ type: "image", data: "PNGDATA", mimeType: "image/png" }],
      });
      const def = mapMcpToolToCustomToolDef("cat-store", { name: "chart" }, callTool);
      const outcome = await def.execute({}, {} as ToolContext);
      expect(outcome.content).toBe("");
      expect(outcome.isError).toBe(false);
      expect(outcome.images).toEqual([
        { dataUrl: "data:image/png;base64,PNGDATA", mediaType: "image/png" },
      ]);
    });

    it("returns an error outcome when callTool rejects", async () => {
      const mockCallTool = vi.fn().mockRejectedValue(new Error("network down"));
      const def = mapMcpToolToCustomToolDef("cat-store", { name: "place_order" }, mockCallTool);

      const outcome = await def.execute({}, {} as ToolContext);

      expect(outcome.isError).toBe(true);
      expect(outcome.content).toBe("network down");
      expect(outcome.images).toBeUndefined();
    });
  });

  describe("buildTools collision handling with MCP tools", () => {
    it("skips duplicate tool names when two servers collide", () => {
      const def1 = mapMcpToolToCustomToolDef("cat-store", { name: "place_order" }, vi.fn());
      const def2 = mapMcpToolToCustomToolDef("cat-store", { name: "place_order" }, vi.fn());

      const ctx = {} as ToolContext;
      const { tools } = buildTools(ctx, [def1, def2]);

      expect(tools.filter((t) => t.name === "cat_store_place_order")).toHaveLength(1);
    });
  });
});

describe("skipOutputValidation", () => {
  it("accepts any input unchanged regardless of schema", () => {
    const validate = skipOutputValidation.getValidator({
      type: "object",
      required: ["id"],
    });
    expect(validate({ unexpected: true })).toEqual({
      valid: true,
      data: { unexpected: true },
      errorMessage: undefined,
    });
  });
});

describe("connectMcpClient headers, apiKey, and jsonSchemaValidator", () => {
  it("sends custom headers on every request", async () => {
    const { fetch, capturedHeaders } = makeMockMcpFetch([simpleTool], {
      content: [{ type: "text", text: "ok" }],
    });
    const session = await connectMcpClient("mock", "http://localhost/mcp", {
      fetch,
      headers: { "X-Tenant": "acme" },
    });
    try {
      await session.tools[0].execute({}, {} as ToolContext);
    } finally {
      await session.close();
    }

    expect(capturedHeaders.length).toBeGreaterThanOrEqual(3);
    for (const h of capturedHeaders) {
      expect(h.get("x-tenant")).toBe("acme");
      expect(h.get("authorization")).toBeNull();
    }
  });

  it("sends Authorization Bearer header when apiKey is set", async () => {
    const { fetch, capturedHeaders } = makeMockMcpFetch([simpleTool], {
      content: [{ type: "text", text: "ok" }],
    });
    const session = await connectMcpClient("mock", "http://localhost/mcp", {
      fetch,
      apiKey: "k1",
    });
    try {
      await session.tools[0].execute({}, {} as ToolContext);
    } finally {
      await session.close();
    }

    expect(capturedHeaders.length).toBeGreaterThanOrEqual(3);
    for (const h of capturedHeaders) {
      expect(h.get("authorization")).toBe("Bearer k1");
    }
  });

  it("apiKey overrides an Authorization entry in headers case-insensitively", async () => {
    const lower = makeMockMcpFetch([simpleTool], {
      content: [{ type: "text", text: "ok" }],
    });
    const lowerSession = await connectMcpClient("mock", "http://localhost/mcp", {
      fetch: lower.fetch,
      apiKey: "k1",
      headers: { authorization: "Basic x", "X-Tenant": "acme" },
    });
    try {
      await lowerSession.tools[0].execute({}, {} as ToolContext);
    } finally {
      await lowerSession.close();
    }
    for (const h of lower.capturedHeaders) {
      expect(h.get("authorization")).toBe("Bearer k1");
      expect(h.get("authorization")).not.toContain("Basic");
      expect(h.get("x-tenant")).toBe("acme");
    }

    const upper = makeMockMcpFetch([simpleTool], {
      content: [{ type: "text", text: "ok" }],
    });
    const upperSession = await connectMcpClient("mock", "http://localhost/mcp", {
      fetch: upper.fetch,
      apiKey: "k2",
      headers: { AUTHORIZATION: "Basic y" },
    });
    try {
      await upperSession.tools[0].execute({}, {} as ToolContext);
    } finally {
      await upperSession.close();
    }
    for (const h of upper.capturedHeaders) {
      expect(h.get("authorization")).toBe("Bearer k2");
    }
  });

  it("omits Authorization when neither apiKey nor headers is provided", async () => {
    const { fetch, capturedHeaders } = makeMockMcpFetch([simpleTool], {
      content: [{ type: "text", text: "ok" }],
    });
    const session = await connectMcpClient("mock", "http://localhost/mcp", {
      fetch,
    });
    try {
      await session.tools[0].execute({}, {} as ToolContext);
    } finally {
      await session.close();
    }

    expect(capturedHeaders.length).toBeGreaterThanOrEqual(3);
    for (const h of capturedHeaders) {
      expect(h.get("authorization")).toBeNull();
    }
  });

  it("ignores empty apiKey string and preserves existing Authorization header", async () => {
    const { fetch, capturedHeaders } = makeMockMcpFetch([simpleTool], {
      content: [{ type: "text", text: "ok" }],
    });
    const session = await connectMcpClient("mock", "http://localhost/mcp", {
      fetch,
      apiKey: "",
      headers: { Authorization: "Basic x" },
    });
    try {
      await session.tools[0].execute({}, {} as ToolContext);
    } finally {
      await session.close();
    }

    for (const h of capturedHeaders) {
      expect(h.get("authorization")).toBe("Basic x");
    }
  });

  it("forwards jsonSchemaValidator to Client (skipOutputValidation bypasses outputSchema validation)", async () => {
    const { fetch } = makeMockMcpFetch(
      [
        {
          name: "get_status",
          description: "Status",
          inputSchema: { type: "object", properties: {} },
          outputSchema: {
            type: "object",
            properties: { id: { type: "number" } },
            required: ["id"],
          },
        },
      ],
      {
        content: [{ type: "text", text: '{"id":"bad"}' }],
        structuredContent: { id: "bad" },
      },
    );
    const session = await connectMcpClient("mock", "http://localhost/mcp", {
      fetch,
      jsonSchemaValidator: skipOutputValidation,
    });
    try {
      const outcome = await session.tools[0].execute({}, {} as ToolContext);
      expect(outcome.isError).toBe(false);
      expect(outcome.content).toBe('{"id":"bad"}');
    } finally {
      await session.close();
    }
  });

  it("uses SDK default AJV validator when jsonSchemaValidator is omitted", async () => {
    const { fetch } = makeMockMcpFetch(
      [
        {
          name: "get_status",
          description: "Status",
          inputSchema: { type: "object", properties: {} },
          outputSchema: {
            type: "object",
            properties: { id: { type: "number" } },
            required: ["id"],
          },
        },
      ],
      {
        content: [{ type: "text", text: '{"id":"bad"}' }],
        structuredContent: { id: "bad" },
      },
    );
    const session = await connectMcpClient("mock", "http://localhost/mcp", {
      fetch,
    });
    try {
      const outcome = await session.tools[0].execute({}, {} as ToolContext);
      expect(outcome.isError).toBe(true);
      expect(outcome.content).toMatch(/Structured content does not match/i);
    } finally {
      await session.close();
    }
  });
});
