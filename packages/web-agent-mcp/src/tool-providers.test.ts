import { describe, it, expect, vi } from "vitest";
import { mcpToolProviders, type McpServerConfig } from "./tool-providers.js";
import { skipOutputValidation, type McpClientSession } from "./client.js";
import { buildSystemPromptParts } from "@cuatoi/web-agent-core";

function makeSession(toolNames: string[], serverName = "srv"): McpClientSession {
  return {
    serverName,
    serverUrl: `http://x/${serverName}`,
    tools: toolNames.map((t) => ({
      name: `${serverName}_${t}`,
      description: t,
      inputSchema: { type: "object", properties: {} },
      execute: vi.fn().mockResolvedValue({ content: "ok" }),
    })),
    client: {},
    transport: {},
    close: vi.fn().mockResolvedValue(undefined),
  };
}

describe("mcpToolProviders", () => {
  it("one provider per server, carrying name and required", () => {
    const servers: McpServerConfig[] = [
      { name: "a", description: "desc a", url: "http://x/a", required: true },
      { name: "b", description: "desc b", url: "http://x/b", required: false },
    ];
    const providers = mcpToolProviders(servers);
    expect(providers).toHaveLength(2);
    expect(providers.map((p) => [p.name, p.required])).toEqual([
      ["a", true],
      ["b", false],
    ]);
  });

  it("empty server list -> empty provider array", () => {
    const mockConnect = vi.fn();
    const providers = mcpToolProviders([], { connect: mockConnect });
    expect(providers).toHaveLength(0);
    expect(mockConnect).not.toHaveBeenCalled();
  });

  it("load() returns the session's tools tagged with the MCP prompt snippet", async () => {
    const session = makeSession(["t1", "t2"], "srv");
    const mockConnect = vi.fn().mockResolvedValue(session);

    const servers: McpServerConfig[] = [
      { name: "srv", description: "my desc", url: "http://x/srv", required: true },
    ];
    const providers = mcpToolProviders(servers, { connect: mockConnect });

    const tools = await providers[0].load();
    expect(tools).toHaveLength(2);
    expect(tools.map((t) => t.name)).toEqual(["srv_t1", "srv_t2"]);
    expect(tools[0].promptSnippet).toBe("srv (MCP server) — my desc");
    expect(tools[1].promptSnippet).toBe("srv (MCP server) — my desc");
  });

  it("load() does not mutate the session's own tool objects", async () => {
    const session = makeSession(["t1"], "srv");
    const mockConnect = vi.fn().mockResolvedValue(session);

    const servers: McpServerConfig[] = [
      { name: "srv", description: "my desc", url: "http://x/srv", required: true },
    ];
    const providers = mcpToolProviders(servers, { connect: mockConnect });

    await providers[0].load();
    expect(session.tools[0].promptSnippet).toBeUndefined();
  });

  it("dispose() closes the session, and is a safe no-op before load()", async () => {
    const session = makeSession(["t1"], "srv");
    const mockConnect = vi.fn().mockResolvedValue(session);

    const servers: McpServerConfig[] = [
      { name: "srv", description: "my desc", url: "http://x/srv", required: true },
    ];

    // Safe before load
    const p1 = mcpToolProviders(servers, { connect: mockConnect })[0];
    await expect(p1.dispose?.()).resolves.toBeUndefined();
    expect(session.close).not.toHaveBeenCalled();

    // Closes session after load
    const p2 = mcpToolProviders(servers, { connect: mockConnect })[0];
    await p2.load();
    await p2.dispose?.();
    expect(session.close).toHaveBeenCalledTimes(1);
  });

  it("prompt-snippet de-duplication", async () => {
    const session = makeSession(["t1", "t2", "t3"], "srv");
    const mockConnect = vi.fn().mockResolvedValue(session);

    const servers: McpServerConfig[] = [
      { name: "srv", description: "my desc", url: "http://x/srv", required: true },
    ];
    const provider = mcpToolProviders(servers, { connect: mockConnect })[0];
    const tools = await provider.load();

    const toolSnippets = tools
      .map((t) => t.promptSnippet)
      .filter((s): s is string => typeof s === "string");
    const toolNames = tools.map((t) => t.name);

    const app: Parameters<typeof buildSystemPromptParts>[0] = {
      appName: "TestApp",
      appDescription: "A test app",
      route: "/",
      stateShapeSummary: "",
    };
    const { full } = buildSystemPromptParts(app, { toolSnippets, toolNames });

    const line = "- srv (MCP server) — my desc";
    const occurrences = full.split(line).length - 1;
    expect(occurrences).toBe(1);
  });
});

describe("per-server apiKey, headers, and shared options", () => {
  it("passes per-server apiKey and headers to connect", async () => {
    const session = makeSession(["t1"], "srv");
    const mockConnect = vi.fn().mockResolvedValue(session);

    const servers: McpServerConfig[] = [
      {
        name: "srv",
        description: "my desc",
        url: "http://x/srv",
        required: true,
        apiKey: "srv-key",
        headers: { "X-Srv": "1" },
      },
    ];
    const provider = mcpToolProviders(servers, { connect: mockConnect })[0];

    await provider.load();

    expect(mockConnect).toHaveBeenCalledWith(
      "srv",
      "http://x/srv",
      expect.objectContaining({
        apiKey: "srv-key",
        headers: { "X-Srv": "1" },
      }),
    );
  });

  it("per-server apiKey and headers override shared options of the same name while preserving other shared headers", async () => {
    const mockConnect = vi
      .fn()
      .mockResolvedValueOnce(makeSession(["t1"], "a"))
      .mockResolvedValueOnce(makeSession(["t1"], "b"));

    const servers: McpServerConfig[] = [
      {
        name: "a",
        description: "desc a",
        url: "http://x/a",
        required: true,
        apiKey: "srv-key",
        headers: { "X-Override": "srv", "X-Srv": "1" },
      },
      { name: "b", description: "desc b", url: "http://x/b", required: true },
    ];
    const providers = mcpToolProviders(servers, {
      connect: mockConnect,
      apiKey: "shared-key",
      headers: { "X-Shared": "s", "X-Override": "shared" },
      jsonSchemaValidator: skipOutputValidation,
    });

    await providers[0].load();
    await providers[1].load();

    expect(mockConnect).toHaveBeenNthCalledWith(
      1,
      "a",
      "http://x/a",
      expect.objectContaining({
        apiKey: "srv-key",
        headers: { "X-Shared": "s", "X-Override": "srv", "X-Srv": "1" },
        jsonSchemaValidator: skipOutputValidation,
      }),
    );
    expect(mockConnect).toHaveBeenNthCalledWith(
      2,
      "b",
      "http://x/b",
      expect.objectContaining({
        apiKey: "shared-key",
        headers: { "X-Shared": "s", "X-Override": "shared" },
        jsonSchemaValidator: skipOutputValidation,
      }),
    );
  });

  it("merges header names without regard to letter case, and the server value wins", async () => {
    const session = makeSession(["t1"], "srv");
    const mockConnect = vi.fn().mockResolvedValue(session);

    const servers: McpServerConfig[] = [
      {
        name: "srv",
        description: "my desc",
        url: "http://x/srv",
        required: true,
        headers: { "x-tenant": "server" },
      },
    ];
    const provider = mcpToolProviders(servers, {
      connect: mockConnect,
      headers: { "X-Tenant": "shared" },
    })[0];

    await provider.load();

    const connectOptions = mockConnect.mock.calls[0][2] as {
      headers?: Record<string, string>;
    };
    const tenantHeaders = Object.entries(connectOptions.headers ?? {}).filter(
      ([name]) => name.toLowerCase() === "x-tenant",
    );
    expect(tenantHeaders).toEqual([["x-tenant", "server"]]);
  });

  it("merges an Authorization header without regard to letter case when no apiKey is set", async () => {
    const session = makeSession(["t1"], "srv");
    const mockConnect = vi.fn().mockResolvedValue(session);

    const servers: McpServerConfig[] = [
      {
        name: "srv",
        description: "my desc",
        url: "http://x/srv",
        required: true,
        headers: { authorization: "Basic server" },
      },
    ];
    const provider = mcpToolProviders(servers, {
      connect: mockConnect,
      headers: { Authorization: "Basic shared" },
    })[0];

    await provider.load();

    const connectOptions = mockConnect.mock.calls[0][2] as {
      headers?: Record<string, string>;
    };
    const authHeaders = Object.entries(connectOptions.headers ?? {}).filter(
      ([name]) => name.toLowerCase() === "authorization",
    );
    expect(authHeaders).toEqual([["authorization", "Basic server"]]);
  });

  it('each provider carries the label MCP server "<name>"', () => {
    const servers: McpServerConfig[] = [
      { name: "a", description: "desc a", url: "http://x/a", required: true },
      { name: "b", description: "desc b", url: "http://x/b", required: false },
    ];
    const providers = mcpToolProviders(servers);

    expect(providers.map((p) => p.label)).toEqual([
      'MCP server "a"',
      'MCP server "b"',
    ]);
  });
});
