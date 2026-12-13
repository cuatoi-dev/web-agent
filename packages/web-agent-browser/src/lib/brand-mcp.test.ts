import { beforeEach, describe, expect, it, vi } from "vitest";
import { mapMcpToolToCustomToolDef, skipOutputValidation } from "@cuatoi/web-agent-mcp";
import { EMPTY_BRAND } from "./brand";
import { brandMcpProviders } from "./brand-mcp";
import type { AgentBrand, BrandAgent } from "./types";

const ORDERS = {
  name: "cat-store",
  description: "Orders",
  url: "http://localhost:20030/mcp",
  required: false,
  apiKey: "k1",
  headers: { "X-Tenant": "acme" },
};
const CATALOG = {
  name: "catalog",
  description: "Catalog",
  url: "https://mcp.acme.example/catalog",
  required: true,
};
const brand: AgentBrand = { ...EMPTY_BRAND, mcp: [ORDERS, CATALOG] };

function agent(mcp: BrandAgent["mcp"], tools: BrandAgent["tools"] = "*"): BrandAgent {
  return { id: "a", displayName: "A", description: "D", instructions: "I", tools, skills: "*", mcp };
}

/** A fake connect: every server offers place_order and delete_order. */
const connect = vi.fn();

beforeEach(() => {
  connect.mockReset();
  connect.mockImplementation((name: string, url: string) =>
    Promise.resolve({
      serverName: name,
      serverUrl: url,
      client: {},
      transport: {},
      close: () => Promise.resolve(),
      tools: ["place_order", "delete_order"].map((t) =>
        mapMcpToolToCustomToolDef(name, { name: t }, () => Promise.resolve({ content: [] }))),
    }));
});

describe("brandMcpProviders", () => {
  it("no mcp key: no providers", () => {
    expect(brandMcpProviders(brand, agent({}), { connect })).toEqual([]);
  });

  it("one provider per named server, in plugin.yml order", () => {
    const providers = brandMcpProviders(
      brand,
      agent({
        catalog: { tools: "*", excludeTools: [] },
        "cat-store": { tools: "*", excludeTools: [] },
      }),
      { connect },
    );
    expect(providers.map((p) => p.name)).toEqual(["cat-store", "catalog"]);
    expect(providers.map((p) => p.required)).toEqual([false, true]);
    expect(providers.map((p) => p.label)).toEqual(['MCP server "cat-store"', 'MCP server "catalog"']);
  });

  it('"*" keeps every tool, with the sanitized prefix', async () => {
    const providers = brandMcpProviders(
      brand,
      agent({ "cat-store": { tools: "*", excludeTools: [] } }),
      { connect },
    );
    const loaded = await providers[0].load();
    expect(loaded.map((t) => t.name)).toEqual(["cat_store_place_order", "cat_store_delete_order"]);
  });

  it("excludeTools removes by bare name", async () => {
    const providers = brandMcpProviders(
      brand,
      agent({ "cat-store": { tools: "*", excludeTools: ["place_order"] } }),
      { connect },
    );
    const loaded = await providers[0].load();
    expect(loaded.map((t) => t.name)).toEqual(["cat_store_delete_order"]);
  });

  it("a tools list keeps only those", async () => {
    const providers = brandMcpProviders(
      brand,
      agent({ "cat-store": { tools: ["place_order"], excludeTools: [] } }),
      { connect },
    );
    const loaded = await providers[0].load();
    expect(loaded.map((t) => t.name)).toEqual(["cat_store_place_order"]);
  });

  it("a listed tool the server lacks is ignored", async () => {
    const providers = brandMcpProviders(
      brand,
      agent({ "cat-store": { tools: ["nope"], excludeTools: [] } }),
      { connect },
    );
    const loaded = await providers[0].load();
    expect(loaded).toEqual([]);
  });

  it("the agent's built-in tools list does not filter MCP tools", async () => {
    const providers = brandMcpProviders(
      brand,
      agent({ "cat-store": { tools: "*", excludeTools: [] } }, ["read_tabs"]),
      { connect },
    );
    const loaded = await providers[0].load();
    expect(loaded.map((t) => t.name)).toEqual(["cat_store_place_order", "cat_store_delete_order"]);
  });

  it("the brand apiKey, headers and the CSP-safe validator reach connect", async () => {
    const providers = brandMcpProviders(
      brand,
      agent({ "cat-store": { tools: "*", excludeTools: [] } }),
      { connect },
    );
    await providers[0].load();
    expect(connect).toHaveBeenCalledWith(
      "cat-store",
      "http://localhost:20030/mcp",
      expect.objectContaining({
        apiKey: "k1",
        headers: { "X-Tenant": "acme" },
        jsonSchemaValidator: skipOutputValidation,
      }),
    );
  });

  it("a brandKeys override replaces the brand apiKey", async () => {
    const providers = brandMcpProviders(brand, agent({ "cat-store": { tools: "*", excludeTools: [] } }), {
      connect,
      brandKeys: { "cat-store": "override-key" },
    });
    await providers[0].load();
    expect(connect).toHaveBeenCalledWith(
      "cat-store",
      ORDERS.url,
      expect.objectContaining({ apiKey: "override-key" }),
    );
  });

  it("a blank brandKeys override falls back to the brand apiKey", async () => {
    const providers = brandMcpProviders(brand, agent({ "cat-store": { tools: "*", excludeTools: [] } }), {
      connect,
      brandKeys: { "cat-store": "  " },
    });
    await providers[0].load();
    expect(connect).toHaveBeenCalledWith("cat-store", ORDERS.url, expect.objectContaining({ apiKey: "k1" }));
  });

  it("a server name that is not in brand.mcp is skipped", () => {
    expect(
      brandMcpProviders(brand, agent({ ghost: { tools: "*", excludeTools: [] } }), { connect }),
    ).toEqual([]);
  });

  it("user servers reach an agent when named, after brand servers, with brand winning clashes", async () => {
    const user1 = {
      name: "my-notes",
      description: "Notes",
      url: "http://localhost:20032/mcp",
      required: false,
      apiKey: "uk1",
      headers: { "X-U": "1" },
    };
    const user2 = {
      name: "extra",
      description: "Extra",
      url: "http://localhost:20033/mcp",
      required: false,
    };
    const clash = {
      name: "cat-store",
      description: "User clash",
      url: "http://localhost:29999/mcp",
      required: false,
      apiKey: "user-clash-key",
    };

    const providers = brandMcpProviders(
      brand,
      agent({
        "my-notes": { tools: "*", excludeTools: [] },
        "cat-store": { tools: "*", excludeTools: [] },
      }),
      {
        connect,
        brandKeys: { "cat-store": "brand-override" },
        userServers: [user1, user2, clash],
      },
    );

    expect(providers.map((p) => p.name)).toEqual(["cat-store", "my-notes"]);
    expect(providers.every((p) => !p.required)).toBe(true);
    await providers[0].load();
    await providers[1].load();
    expect(connect).toHaveBeenNthCalledWith(
      1,
      "cat-store",
      ORDERS.url,
      expect.objectContaining({ apiKey: "brand-override" }),
    );
    expect(connect).toHaveBeenNthCalledWith(
      2,
      "my-notes",
      user1.url,
      expect.objectContaining({ apiKey: "uk1", headers: { "X-U": "1" } }),
    );
  });
});
