import { describe, expect, it, vi } from "vitest";
import { mapMcpToolToCustomToolDef, skipOutputValidation } from "@cuatoi/web-agent-mcp";
import { EMPTY_BRAND } from "./brand";
import { emptyDraft } from "./agent-edit-rules";
import { EMPTY_MCP_STORE } from "./mcp-store";
import {
  MCP_ADD_LINK,
  MCP_ALL_TOOLS_LABEL,
  MCP_BRAND_BADGE,
  MCP_EMPTY_TEXT,
  MCP_MINE_BADGE,
  mcpListError,
  mountAgentMcpSection,
} from "./agent-mcp-section";
import type { AgentBrand } from "./types";
import type { McpConnectFn, McpStore, McpToolListResult } from "./mcp-store.types";

const ORDERS = {
  name: "orders",
  description: "Orders",
  url: "http://localhost:20030/mcp",
  required: false,
  apiKey: "bk",
  headers: { "X-Brand": "1" },
};
const CATALOG = {
  name: "catalog",
  description: "Catalog",
  url: "http://localhost:20031/mcp",
  required: true,
};
const MINE = {
  id: "u1",
  name: "my-notes",
  description: "Notes",
  url: "http://localhost:20032/mcp",
  apiKey: "uk",
  headers: { "X-User": "2" },
};

function fakeConnect(toolsByServer: Record<string, string[]> = {
  orders: ["place_order", "get_order"],
  catalog: ["search_products"],
  "my-notes": ["read_note"],
}): { connect: McpConnectFn; spy: ReturnType<typeof vi.fn> } {
  const spy = vi.fn((name: string, url: string) => {
    const tools = (toolsByServer[name] ?? []).map((t) =>
      mapMcpToolToCustomToolDef(name, { name: t }, () => Promise.resolve({ content: [] })));
    return Promise.resolve({
      serverName: name,
      serverUrl: url,
      client: {},
      transport: {},
      close: () => Promise.resolve(),
      tools,
    });
  });
  return { connect: spy, spy };
}

const flush = (): Promise<void> => new Promise((r) => setTimeout(r, 0));

describe("mountAgentMcpSection", () => {
  it("no servers renders empty state and wires onOpenMcpTab", () => {
    const onOpenMcpTab = vi.fn();
    const { root } = mountAgentMcpSection({
      id: "edit-tesagent",
      draft: emptyDraft(),
      brand: EMPTY_BRAND,
      store: EMPTY_MCP_STORE,
      cache: new Map(),
      onOpenMcpTab,
    });
    const empty = root.querySelector(".edit-mcp-empty")!;
    expect(empty.textContent).toContain(MCP_EMPTY_TEXT);
    expect(empty.textContent).toContain(MCP_ADD_LINK);
    root.querySelector<HTMLButtonElement>(".edit-mcp-open")!.click();
    expect(onOpenMcpTab).toHaveBeenCalledTimes(1);

    const noLink = mountAgentMcpSection({
      id: "edit-tesagent",
      draft: emptyDraft(),
      brand: EMPTY_BRAND,
      store: EMPTY_MCP_STORE,
      cache: new Map(),
    });
    expect(noLink.root.querySelector(".edit-mcp-open")).toBeNull();
  });

  it("order and badges: brand servers first in brand order, then user servers", () => {
    const brand: AgentBrand = { ...EMPTY_BRAND, mcp: [ORDERS, CATALOG] };
    const store: McpStore = { servers: [MINE], brandKeys: {} };
    const { root } = mountAgentMcpSection({
      id: "edit-tesagent",
      draft: emptyDraft(),
      brand,
      store,
      cache: new Map(),
    });
    const rows = [...root.querySelectorAll<HTMLElement>(".mcp-srv")];
    expect(rows.map((r) => r.dataset.mcpName)).toEqual(["orders", "catalog", "my-notes"]);
    expect(rows.map((r) => r.dataset.mcpKind)).toEqual(["brand", "brand", "user"]);
    expect(rows.map((r) => r.querySelector(".mcp-badge")?.textContent)).toEqual([
      MCP_BRAND_BADGE,
      MCP_BRAND_BADGE,
      MCP_MINE_BADGE,
    ]);
  });

  it("initial choice from the draft ticks server, All tools, and disables tool boxes", async () => {
    const brand: AgentBrand = { ...EMPTY_BRAND, mcp: [ORDERS] };
    const draft = { ...emptyDraft(), mcp: { orders: { tools: "*" as const, excludeTools: [] } } };
    const { connect } = fakeConnect();
    const { root } = mountAgentMcpSection({
      id: "edit-tesagent",
      draft,
      brand,
      store: EMPTY_MCP_STORE,
      cache: new Map(),
      connect,
    });
    document.body.replaceChildren(root);
    await flush();
    const row = root.querySelector<HTMLElement>('[data-mcp-name="orders"]')!;
    expect(row.querySelector<HTMLInputElement>(".mcp-srv-check")!.checked).toBe(true);
    const all = row.querySelector<HTMLInputElement>(".mcp-all")!;
    expect(all.checked).toBe(true);
    expect(all.parentElement!.textContent?.trim()).toBe(MCP_ALL_TOOLS_LABEL);
    const inputs = [...row.querySelectorAll<HTMLInputElement>("input[data-tool]")];
    expect(inputs.map((i) => i.dataset.tool)).toEqual(["place_order", "get_order"]);
    expect(inputs.every((i) => i.checked && i.disabled)).toBe(true);
  });

  it("excludeTools shows unpacked while All tools is on", async () => {
    const brand: AgentBrand = { ...EMPTY_BRAND, mcp: [ORDERS] };
    const draft = {
      ...emptyDraft(),
      mcp: { orders: { tools: "*" as const, excludeTools: ["get_order"] } },
    };
    const { connect } = fakeConnect();
    const { root } = mountAgentMcpSection({
      id: "edit-tesagent",
      draft,
      brand,
      store: EMPTY_MCP_STORE,
      cache: new Map(),
      connect,
    });
    document.body.replaceChildren(root);
    await flush();
    const place = root.querySelector<HTMLInputElement>('input[data-tool="place_order"]')!;
    const get = root.querySelector<HTMLInputElement>('input[data-tool="get_order"]')!;
    expect(place.checked).toBe(true);
    expect(place.disabled).toBe(true);
    expect(get.checked).toBe(false);
    expect(get.disabled).toBe(true);
  });

  it("ticking lists the bare names and passes credentials and skipOutputValidation", async () => {
    const brand: AgentBrand = { ...EMPTY_BRAND, mcp: [ORDERS] };
    const draft = emptyDraft();
    const { connect, spy } = fakeConnect();
    const { root } = mountAgentMcpSection({
      id: "edit-tesagent",
      draft,
      brand,
      store: EMPTY_MCP_STORE,
      cache: new Map(),
      connect,
    });
    document.body.replaceChildren(root);
    const check = root.querySelector<HTMLInputElement>('[data-mcp-name="orders"] .mcp-srv-check')!;
    check.checked = true;
    check.dispatchEvent(new Event("change"));
    await flush();
    expect(spy).toHaveBeenCalledTimes(1);
    expect(spy).toHaveBeenCalledWith("orders", ORDERS.url, {
      apiKey: "bk",
      headers: { "X-Brand": "1" },
      jsonSchemaValidator: skipOutputValidation,
    });
    const tools = [...root.querySelectorAll<HTMLInputElement>("input[data-tool]")].map(
      (i) => i.dataset.tool,
    );
    expect(tools).toEqual(["place_order", "get_order"]);
  });

  it("a tick/untick/tick cycle connects once via cache", async () => {
    const brand: AgentBrand = { ...EMPTY_BRAND, mcp: [ORDERS] };
    const cache = new Map<string, Promise<McpToolListResult>>();
    const { connect, spy } = fakeConnect();
    const { root } = mountAgentMcpSection({
      id: "edit-tesagent",
      draft: emptyDraft(),
      brand,
      store: EMPTY_MCP_STORE,
      cache,
      connect,
    });
    document.body.replaceChildren(root);
    const check = root.querySelector<HTMLInputElement>('[data-mcp-name="orders"] .mcp-srv-check')!;
    check.checked = true;
    check.dispatchEvent(new Event("change"));
    await flush();
    check.checked = false;
    check.dispatchEvent(new Event("change"));
    check.checked = true;
    check.dispatchEvent(new Event("change"));
    await flush();
    expect(spy).toHaveBeenCalledTimes(1);
  });

  it("a failed list keeps the choice", async () => {
    const brand: AgentBrand = { ...EMPTY_BRAND, mcp: [ORDERS] };
    const draft = emptyDraft();
    const connect: McpConnectFn = () => Promise.reject(new Error("boom"));
    const { root } = mountAgentMcpSection({
      id: "edit-tesagent",
      draft,
      brand,
      store: EMPTY_MCP_STORE,
      cache: new Map(),
      connect,
    });
    document.body.replaceChildren(root);
    const check = root.querySelector<HTMLInputElement>('[data-mcp-name="orders"] .mcp-srv-check')!;
    check.checked = true;
    check.dispatchEvent(new Event("change"));
    await flush();
    expect(root.querySelector(".mcp-tool-error")!.textContent).toBe(mcpListError("boom"));
    expect(draft.mcp.orders).toEqual({ tools: "*", excludeTools: [] });
  });

  it("All tools off, tool ticks, all tools off after exclusion, and unticking server", async () => {
    const brand: AgentBrand = { ...EMPTY_BRAND, mcp: [ORDERS] };
    const draft = { ...emptyDraft(), mcp: { orders: { tools: "*" as const, excludeTools: [] } } };
    const { connect } = fakeConnect();
    const { root } = mountAgentMcpSection({
      id: "edit-tesagent",
      draft,
      brand,
      store: EMPTY_MCP_STORE,
      cache: new Map(),
      connect,
    });
    document.body.replaceChildren(root);
    await flush();

    // All tools off
    const all = root.querySelector<HTMLInputElement>(".mcp-all")!;
    all.checked = false;
    all.dispatchEvent(new Event("change"));
    expect(draft.mcp.orders).toEqual({ tools: ["place_order", "get_order"], excludeTools: [] });
    const place = () => root.querySelector<HTMLInputElement>('input[data-tool="place_order"]')!;
    const get = () => root.querySelector<HTMLInputElement>('input[data-tool="get_order"]')!;
    expect(place().disabled).toBe(false);
    expect(get().disabled).toBe(false);

    // Tool ticks: untick place_order, then tick it again (keeps list order)
    place().checked = false;
    place().dispatchEvent(new Event("change"));
    expect(draft.mcp.orders).toEqual({ tools: ["get_order"], excludeTools: [] });
    place().checked = true;
    place().dispatchEvent(new Event("change"));
    expect(draft.mcp.orders).toEqual({ tools: ["place_order", "get_order"], excludeTools: [] });

    // Unticking server clears draft.mcp[name] and tool list
    const check = root.querySelector<HTMLInputElement>('[data-mcp-name="orders"] .mcp-srv-check')!;
    check.checked = false;
    check.dispatchEvent(new Event("change"));
    expect("orders" in draft.mcp).toBe(false);
    expect(root.querySelector('[data-mcp-name="orders"] .mcp-tools')!.children.length).toBe(0);
  });

  it("all tools off after an exclusion yields only the non-excluded tools", async () => {
    const brand: AgentBrand = { ...EMPTY_BRAND, mcp: [ORDERS] };
    const draft = {
      ...emptyDraft(),
      mcp: { orders: { tools: "*" as const, excludeTools: ["get_order"] } },
    };
    const { connect } = fakeConnect();
    const { root } = mountAgentMcpSection({
      id: "edit-tesagent",
      draft,
      brand,
      store: EMPTY_MCP_STORE,
      cache: new Map(),
      connect,
    });
    document.body.replaceChildren(root);
    await flush();
    const all = root.querySelector<HTMLInputElement>(".mcp-all")!;
    all.checked = false;
    all.dispatchEvent(new Event("change"));
    expect(draft.mcp.orders).toEqual({ tools: ["place_order"], excludeTools: [] });
  });
});
