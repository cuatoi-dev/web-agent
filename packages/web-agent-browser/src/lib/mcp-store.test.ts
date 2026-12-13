import "fake-indexeddb/auto";
import { describe, expect, it, vi } from "vitest";
import { skipOutputValidation } from "@cuatoi/web-agent-mcp";
import { createIdbKeyVault } from "./key-vault";
import {
  EMPTY_MCP_STORE,
  MCP_NAME_DUPLICATE_ERROR,
  MCP_NAME_REQUIRED_ERROR,
  MCP_URL_INVALID_ERROR,
  brandKeyStateText,
  buildUserMcpServer,
  deleteUserMcpServer,
  readMcpStore,
  saveUserMcpServer,
  setMcpBrandKey,
  testMcpServer,
  usedByText,
  userKeyStateText,
  validateMcpServerDraft,
  writeMcpStore,
} from "./mcp-store";
import type { BrandAgent } from "./types";
import type { McpServerDraft, McpStorage, UserMcpServer } from "./mcp-store.types";

function fakeStorage(data: Record<string, unknown> = {}): McpStorage & { data: Record<string, unknown> } {
  return {
    data,
    get: () => Promise.resolve(structuredClone(data)),
    set: (items) => {
      Object.assign(data, structuredClone(items));
      return Promise.resolve();
    },
  };
}

const server = (over: Partial<UserMcpServer> = {}): UserMcpServer => ({
  id: "1",
  name: "notes",
  description: "",
  url: "http://localhost:1/mcp",
  apiKey: "",
  headers: {},
  ...over,
});

const draft = (over: Partial<McpServerDraft> = {}): McpServerDraft => ({
  name: "notes",
  description: "",
  url: "http://localhost:1/mcp",
  apiKey: "",
  headers: [],
  ...over,
});

describe("readMcpStore and writeMcpStore", () => {
  it("seals keys in storage and opens them on read", async () => {
    const storage = fakeStorage();
    const vault = createIdbKeyVault();
    const store = {
      servers: [server({ apiKey: "secret" }), server({ id: "2", name: "open" })],
      brandKeys: { orders: "override", empty: "  " },
    };
    await writeMcpStore(store, storage, vault);

    const saved = storage.data.mcpServers as UserMcpServer[];
    const savedKeys = storage.data.mcpBrandKeys as Record<string, string>;
    expect(saved[0].apiKey.startsWith("enc:v1:")).toBe(true);
    expect(saved[1].apiKey).toBe("");
    expect(savedKeys.orders.startsWith("enc:v1:")).toBe(true);
    expect(Object.keys(savedKeys)).toEqual(["orders"]);

    const read = await readMcpStore(storage, vault);
    expect(read.servers.map((s) => s.apiKey)).toEqual(["secret", ""]);
    expect(read.brandKeys).toEqual({ orders: "override" });
  });

  it("skips malformed entries", async () => {
    const storage = fakeStorage({
      mcpServers: [
        null,
        "x",
        { name: "no-id", url: "http://a" },
        { id: "3", url: "http://a" },
        { id: "4", name: "no-url" },
        { id: "5", name: "ok", url: "http://a", headers: { A: "1", B: 2 } },
      ],
      mcpBrandKeys: { a: 1, b: "plain" },
    });
    const read = await readMcpStore(storage, null);
    expect(read.servers).toEqual([server({ id: "5", name: "ok", url: "http://a", headers: { A: "1" } })]);
    expect(read.brandKeys).toEqual({ b: "plain" });
  });

  it("returns the empty store for empty or corrupt storage", async () => {
    expect(await readMcpStore(fakeStorage(), null)).toEqual(EMPTY_MCP_STORE);
    expect(await readMcpStore(fakeStorage({ mcpServers: "x", mcpBrandKeys: [] }), null)).toEqual(EMPTY_MCP_STORE);
  });
});

describe("store changes", () => {
  it("saveUserMcpServer appends, then replaces by id in place", () => {
    let store = saveUserMcpServer({ servers: [server()], brandKeys: {} }, server({ id: "2", name: "b" }));
    store = saveUserMcpServer(store, server({ name: "renamed" }));
    expect(store.servers.map((s) => s.name)).toEqual(["renamed", "b"]);
  });

  it("deleteUserMcpServer removes only that id", () => {
    const store = deleteUserMcpServer({ servers: [server(), server({ id: "2" })], brandKeys: {} }, "1");
    expect(store.servers.map((s) => s.id)).toEqual(["2"]);
  });

  it("setMcpBrandKey trims, and a blank value deletes", () => {
    const set = setMcpBrandKey(EMPTY_MCP_STORE, "orders", " k ");
    expect(set.brandKeys).toEqual({ orders: "k" });
    expect(setMcpBrandKey(set, "orders", "  ").brandKeys).toEqual({});
  });
});

describe("validateMcpServerDraft", () => {
  const users = [server()];

  it("requires a name", () => {
    expect(validateMcpServerDraft(draft({ name: " " }), [], []).name).toBe(MCP_NAME_REQUIRED_ERROR);
  });

  it("rejects a brand or user name, case-sensitive", () => {
    expect(validateMcpServerDraft(draft({ name: "orders" }), ["orders"], []).name).toBe(MCP_NAME_DUPLICATE_ERROR);
    expect(validateMcpServerDraft(draft({ name: "Orders" }), ["orders"], [])).toEqual({});
    expect(validateMcpServerDraft(draft(), [], users).name).toBe(MCP_NAME_DUPLICATE_ERROR);
    expect(validateMcpServerDraft(draft(), [], users, "1")).toEqual({});
  });

  it("accepts only http and https URLs", () => {
    for (const url of ["ftp://x", "not-a-url"]) {
      expect(validateMcpServerDraft(draft({ url }), [], []).url).toBe(MCP_URL_INVALID_ERROR);
    }
    expect(validateMcpServerDraft(draft({ url: "https://x/mcp" }), [], [])).toEqual({});
  });
});

describe("buildUserMcpServer", () => {
  it("trims the fields and drops header rows with a blank name", () => {
    const built = buildUserMcpServer(
      draft({
        name: " n ",
        url: " http://a ",
        apiKey: " k ",
        headers: [
          { name: " X-A ", value: " 1 " },
          { name: " ", value: "lost" },
        ],
      }),
      () => "new-id",
    );
    expect(built).toEqual(server({ id: "new-id", name: "n", url: "http://a", apiKey: "k", headers: { "X-A": "1" } }));
  });
});

describe("testMcpServer", () => {
  const session = (tools: string[], close = vi.fn(() => Promise.resolve())) => ({
    close,
    connect: vi.fn(() => Promise.resolve({ tools: tools.map((name) => ({ name })), close } as never)),
  });

  it("passes the key, headers and validator, lists bare names and closes", async () => {
    const { connect, close } = session(["my_notes_place_order", "my_notes_get_order"]);
    const result = await testMcpServer(
      { name: "my-notes", url: "http://a", apiKey: "k", headers: { "X-A": "1" } },
      connect,
    );
    expect(result).toEqual({ ok: true, text: "Connected: 2 tools (place_order, get_order)" });
    expect(connect).toHaveBeenCalledWith("my-notes", "http://a", {
      apiKey: "k",
      headers: { "X-A": "1" },
      jsonSchemaValidator: skipOutputValidation,
    });
    expect(close).toHaveBeenCalledOnce();
  });

  it("reports a server with no tools", async () => {
    const { connect } = session([]);
    expect(await testMcpServer({ name: "a", url: "http://a" }, connect)).toEqual({
      ok: true,
      text: "Connected: 0 tools",
    });
  });

  it("reports a failed connection without throwing", async () => {
    const connect = vi.fn(() => Promise.reject(new Error("HTTP 401")));
    expect(await testMcpServer({ name: "a", url: "http://a" }, connect)).toEqual({
      ok: false,
      text: "Could not connect: HTTP 401. Check the URL and the key.",
    });
  });
});

describe("row texts", () => {
  const brandServer = { name: "orders", description: "", url: "http://a", required: false };

  it("names where the key comes from", () => {
    expect(brandKeyStateText({ ...brandServer, apiKey: "b" }, { orders: "mine" })).toBe("Key: set by you");
    expect(brandKeyStateText({ ...brandServer, apiKey: "b" }, {})).toBe("Key: brand default");
    expect(brandKeyStateText(brandServer, {})).toBe("No key");
    expect(userKeyStateText(server({ apiKey: "k" }))).toBe("Key: set by you");
    expect(userKeyStateText(server())).toBe("No key");
  });

  it("lists the agents that name the server", () => {
    const agent = (displayName: string, mcp: BrandAgent["mcp"]): BrandAgent => ({
      id: displayName,
      displayName,
      description: "",
      instructions: "",
      tools: "*",
      skills: "*",
      mcp,
    });
    const choice = { tools: "*" as const, excludeTools: [] };
    const agents = [agent("A", { orders: choice }), agent("B", { orders: choice }), agent("C", {})];
    expect(usedByText("orders", agents)).toBe("Used by: A, B");
    expect(usedByText("other", agents)).toBe("Used by: no agent yet");
  });
});
