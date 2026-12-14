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
  MCP_EXCLUDE_HINT,
  MCP_LISTING_TEXT,
  MCP_MINE_BADGE,
  MCP_SECTION_TITLE,
  mcpListError,
  mountAgentMcpSection,
} from "./agent-mcp-section";
import type { AgentBrand } from "./types";
import type { McpConnectFn, McpStore } from "./mcp-store.types";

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

const ID = "edit-tesagent";
const q = <T extends HTMLElement = HTMLElement>(sel: string) => document.querySelector<T>(sel);
const chips = (boxId: string) => [...document.querySelectorAll<HTMLElement>(`#${boxId} .chip`)].map((c) => c.dataset.name);
const openServers = () => q(`#${ID}-mcp-servers-box`)!.click();
const clickRow = (listId: string, name: string) => q(`#${listId} .ms-opt[data-name="${name}"]`)!.click();
const pickServer = (name: string) => { openServers(); clickRow(`${ID}-mcp-servers-list`, name); openServers(); };
const removeChip = (boxId: string, name: string) => q<HTMLButtonElement>(`#${boxId} .chip[data-name="${name}"] .x`)!.click();

describe("mountAgentMcpSection", () => {
  it("S1 no servers renders empty state and wires onOpenMcpTab", () => {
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

  it("S2 groups: Brand and Mine headings, no filter, no All row", () => {
    const brand: AgentBrand = { ...EMPTY_BRAND, mcp: [ORDERS, CATALOG] };
    const store: McpStore = { servers: [MINE], brandKeys: {} };
    const { root } = mountAgentMcpSection({
      id: ID,
      draft: emptyDraft(),
      brand,
      store,
      cache: new Map(),
    });
    document.body.replaceChildren(root);
    openServers();
    expect([...document.querySelectorAll(`#${ID}-mcp-servers-list .ms-group`)].map((t) => t.textContent)).toEqual([
      MCP_BRAND_BADGE,
      MCP_MINE_BADGE,
    ]);
    expect([...document.querySelectorAll<HTMLElement>(`#${ID}-mcp-servers-list .ms-opt`)].map((o) => o.dataset.name)).toEqual([
      "orders",
      "catalog",
      "my-notes",
    ]);
    expect(q(`#${ID}-mcp-servers-filter`)).toBeNull();
    expect(document.querySelectorAll(`#${ID}-mcp-servers-list .ms-opt.all`)).toHaveLength(0);
    expect(q(`#${ID}-mcp-servers-label`)!.textContent).toBe(MCP_SECTION_TITLE);
    expect(document.querySelectorAll(".mcp-srv")).toHaveLength(0);
  });

  it("S3 only user servers shows only Mine heading", () => {
    const store: McpStore = { servers: [MINE], brandKeys: {} };
    const { root } = mountAgentMcpSection({
      id: ID,
      draft: emptyDraft(),
      brand: EMPTY_BRAND,
      store,
      cache: new Map(),
    });
    document.body.replaceChildren(root);
    openServers();
    expect([...document.querySelectorAll(`#${ID}-mcp-servers-list .ms-group`)].map((t) => t.textContent)).toEqual([
      MCP_MINE_BADGE,
    ]);
  });

  it("S4 initial choice and listing state", async () => {
    const brand: AgentBrand = { ...EMPTY_BRAND, mcp: [ORDERS] };
    const draft = emptyDraft();
    draft.mcp = { orders: { tools: "*", excludeTools: ["get_order"] } };
    const { connect } = fakeConnect();
    const { root } = mountAgentMcpSection({
      id: ID,
      draft,
      brand,
      store: EMPTY_MCP_STORE,
      cache: new Map(),
      connect,
    });
    document.body.replaceChildren(root);

    expect(chips(`${ID}-mcp-servers-box`)).toEqual(["orders"]);
    const block = q(`.mcp-srv[data-mcp-name="orders"]`)!;
    expect(block.dataset.mcpKind).toBe("brand");
    expect(block.querySelector(".mcp-name")!.textContent).toBe("orders");
    expect(block.querySelector(".mcp-badge")!.textContent).toBe(MCP_BRAND_BADGE);
    expect(block.querySelector(".mcp-tool-error")!.textContent).toBe(MCP_LISTING_TEXT);

    const toolsBox = q(`#${ID}-mcp-0-tools-box`)!;
    const excludeBox = q(`#${ID}-mcp-0-exclude-box`)!;
    expect(toolsBox.getAttribute("aria-disabled")).toBe("true");
    expect(chips(`${ID}-mcp-0-tools-box`)).toEqual(["*"]);
    expect(toolsBox.querySelector(".chip")!.textContent).toContain(MCP_ALL_TOOLS_LABEL);
    expect(excludeBox.getAttribute("aria-disabled")).toBe("true");
    expect(chips(`${ID}-mcp-0-exclude-box`)).toEqual(["get_order"]);

    await flush();

    expect(block.querySelectorAll(".mcp-tool-error")).toHaveLength(0);
    expect(q(`#${ID}-mcp-0-tools-box`)!.getAttribute("aria-disabled")).toBe("false");
    expect(q(`#${ID}-mcp-0-exclude-box`)!.getAttribute("aria-disabled")).toBe("false");
    expect(chips(`${ID}-mcp-0-exclude-box`)).toEqual(["get_order"]);
    q(`#${ID}-mcp-0-tools-box`)!.click();
    expect([...document.querySelectorAll<HTMLElement>(`#${ID}-mcp-0-tools-list .ms-opt`)].map((o) => o.dataset.name)).toEqual([
      "*",
      "place_order",
      "get_order",
    ]);
    expect(block.querySelector("p.hint")!.textContent).toBe(MCP_EXCLUDE_HINT);
  });

  it("S5 select and remove server chip", async () => {
    const brand: AgentBrand = { ...EMPTY_BRAND, mcp: [ORDERS] };
    const draft = emptyDraft();
    const { connect, spy } = fakeConnect();
    const { root } = mountAgentMcpSection({
      id: ID,
      draft,
      brand,
      store: EMPTY_MCP_STORE,
      cache: new Map(),
      connect,
    });
    document.body.replaceChildren(root);

    pickServer("orders");
    expect(draft.mcp.orders).toEqual({ tools: "*", excludeTools: [] });
    expect(q(`.mcp-srv[data-mcp-name="orders"]`)).not.toBeNull();

    await flush();
    expect(spy).toHaveBeenCalledTimes(1);
    expect(spy).toHaveBeenCalledWith("orders", ORDERS.url, {
      apiKey: "bk",
      headers: { "X-Brand": "1" },
      jsonSchemaValidator: skipOutputValidation,
    });

    removeChip(`${ID}-mcp-servers-box`, "orders");
    expect("orders" in draft.mcp).toBe(false);
    expect(document.querySelectorAll(".mcp-srv")).toHaveLength(0);
  });

  it("S6 cache: reselecting server reuses cached tool list", async () => {
    const brand: AgentBrand = { ...EMPTY_BRAND, mcp: [ORDERS] };
    const draft = emptyDraft();
    const { connect, spy } = fakeConnect();
    const { root } = mountAgentMcpSection({
      id: ID,
      draft,
      brand,
      store: EMPTY_MCP_STORE,
      cache: new Map(),
      connect,
    });
    document.body.replaceChildren(root);

    pickServer("orders");
    await flush();
    removeChip(`${ID}-mcp-servers-box`, "orders");
    pickServer("orders");
    await flush();
    expect(spy).toHaveBeenCalledTimes(1);
  });

  it("S7 failed list keeps pickers disabled with stored chips and omits from listed()", async () => {
    const brand: AgentBrand = { ...EMPTY_BRAND, mcp: [ORDERS] };
    const draft = emptyDraft();
    draft.mcp = { orders: { tools: ["place_order"], excludeTools: [] } };
    const section = mountAgentMcpSection({
      id: ID,
      draft,
      brand,
      store: EMPTY_MCP_STORE,
      cache: new Map(),
      connect: () => Promise.reject(new Error("boom")),
    });
    document.body.replaceChildren(section.root);

    await flush();

    expect(q(".mcp-tool-error")!.textContent).toBe(mcpListError("boom"));
    expect(q(`#${ID}-mcp-0-tools-box`)!.getAttribute("aria-disabled")).toBe("true");
    expect(chips(`${ID}-mcp-0-tools-box`)).toEqual(["place_order"]);
    expect(q(`#${ID}-mcp-0-exclude-box`)!.getAttribute("aria-disabled")).toBe("true");
    expect(draft.mcp.orders).toEqual({ tools: ["place_order"], excludeTools: [] });
    expect(section.listed().has("orders")).toBe(false);
  });

  it("S8 Only these few: removing All disables and clears Excluded; selecting All re-enables", async () => {
    const brand: AgentBrand = { ...EMPTY_BRAND, mcp: [ORDERS] };
    const draft = emptyDraft();
    draft.mcp = { orders: { tools: "*", excludeTools: ["get_order"] } };
    const { connect } = fakeConnect();
    const { root } = mountAgentMcpSection({
      id: ID,
      draft,
      brand,
      store: EMPTY_MCP_STORE,
      cache: new Map(),
      connect,
    });
    document.body.replaceChildren(root);
    await flush();

    removeChip(`${ID}-mcp-0-tools-box`, "*");
    expect(draft.mcp.orders).toEqual({ tools: [], excludeTools: [] });
    expect(q(`#${ID}-mcp-0-exclude-box`)!.getAttribute("aria-disabled")).toBe("true");
    expect(chips(`${ID}-mcp-0-exclude-box`)).toEqual([]);

    q(`#${ID}-mcp-0-tools-box`)!.click();
    clickRow(`${ID}-mcp-0-tools-list`, "place_order");
    expect(draft.mcp.orders).toEqual({ tools: ["place_order"], excludeTools: [] });

    clickRow(`${ID}-mcp-0-tools-list`, "*");
    expect(draft.mcp.orders.tools).toBe("*");
    expect(q(`#${ID}-mcp-0-exclude-box`)!.getAttribute("aria-disabled")).toBe("false");
  });

  it("S9 200 tools and filter", async () => {
    const verbs = ["list", "get", "create", "update", "delete", "search", "archive", "export", "import", "sync"];
    const nouns = [
      "repo", "branch", "issue", "pull_request", "commit", "release", "workflow", "label", "milestone", "comment",
      "user", "team", "project", "webhook", "secret", "deployment", "package", "tag", "gist", "discussion",
    ];
    const names200 = verbs.flatMap((v) => nouns.map((n) => `${v}_${n}`));
    const brand: AgentBrand = { ...EMPTY_BRAND, mcp: [ORDERS] };
    const draft = emptyDraft();
    draft.mcp = { orders: { tools: "*", excludeTools: [] } };
    const { connect } = fakeConnect({ orders: names200 });
    const { root } = mountAgentMcpSection({
      id: ID,
      draft,
      brand,
      store: EMPTY_MCP_STORE,
      cache: new Map(),
      connect,
    });
    document.body.replaceChildren(root);
    await flush();

    q(`#${ID}-mcp-0-exclude-box`)!.click();
    expect(document.querySelectorAll(`#${ID}-mcp-0-exclude-list .ms-opt`)).toHaveLength(200);

    const filter = q<HTMLInputElement>(`#${ID}-mcp-0-exclude-filter`)!;
    filter.value = "delete";
    filter.dispatchEvent(new Event("input"));
    const visible = [...document.querySelectorAll<HTMLElement>(`#${ID}-mcp-0-exclude-list .ms-opt:not([hidden])`)];
    expect(visible).toHaveLength(20);
    expect(visible.every((o) => o.dataset.name?.startsWith("delete_"))).toBe(true);

    clickRow(`${ID}-mcp-0-exclude-list`, "delete_repo");
    clickRow(`${ID}-mcp-0-exclude-list`, "delete_branch");
    expect(draft.mcp.orders.excludeTools).toEqual(["delete_repo", "delete_branch"]);
  });

  it("S10 two servers in server order and independent", async () => {
    const brand: AgentBrand = { ...EMPTY_BRAND, mcp: [ORDERS] };
    const store: McpStore = { servers: [MINE], brandKeys: {} };
    const draft = emptyDraft();
    const { connect } = fakeConnect();
    const { root } = mountAgentMcpSection({
      id: ID,
      draft,
      brand,
      store,
      cache: new Map(),
      connect,
    });
    document.body.replaceChildren(root);

    pickServer("my-notes");
    pickServer("orders");
    expect([...document.querySelectorAll<HTMLElement>(".mcp-srv")].map((b) => b.dataset.mcpName)).toEqual([
      "orders",
      "my-notes",
    ]);
    expect(q(`#${ID}-mcp-1-tools-box`)).not.toBeNull();

    await flush();
    removeChip(`${ID}-mcp-0-tools-box`, "*");
    expect(draft.mcp["my-notes"]).toEqual({ tools: "*", excludeTools: [] });
  });

  it("S11 open-time cleanup drops unknown servers from draft", () => {
    const brand: AgentBrand = { ...EMPTY_BRAND, mcp: [ORDERS] };
    const draft = emptyDraft();
    draft.mcp = {
      ghost: { tools: "*", excludeTools: [] },
      orders: { tools: "*", excludeTools: [] },
    };
    const { root } = mountAgentMcpSection({
      id: ID,
      draft,
      brand,
      store: EMPTY_MCP_STORE,
      cache: new Map(),
    });
    document.body.replaceChildren(root);
    expect(Object.keys(draft.mcp)).toEqual(["orders"]);
    expect(chips(`${ID}-mcp-servers-box`)).toEqual(["orders"]);

    const emptyDraft2 = emptyDraft();
    emptyDraft2.mcp = { ghost: { tools: "*", excludeTools: [] } };
    mountAgentMcpSection({
      id: ID,
      draft: emptyDraft2,
      brand: EMPTY_BRAND,
      store: EMPTY_MCP_STORE,
      cache: new Map(),
    });
    expect(emptyDraft2.mcp).toEqual({});
  });

  it("S12 listed() returns offered tool names after listing", async () => {
    const brand: AgentBrand = { ...EMPTY_BRAND, mcp: [ORDERS] };
    const draft = emptyDraft();
    draft.mcp = { orders: { tools: "*", excludeTools: [] } };
    const { connect } = fakeConnect();
    const section = mountAgentMcpSection({
      id: ID,
      draft,
      brand,
      store: EMPTY_MCP_STORE,
      cache: new Map(),
      connect,
    });
    document.body.replaceChildren(section.root);
    await flush();
    expect(section.listed().get("orders")).toEqual(["place_order", "get_order"]);
  });

  it("S13 server removed while listing is ignored when connect resolves", async () => {
    const brand: AgentBrand = { ...EMPTY_BRAND, mcp: [ORDERS] };
    const draft = emptyDraft();
    let release!: () => void;
    const gate = new Promise<void>((r) => { release = r; });
    const connect: McpConnectFn = async (name, url) => {
      await gate;
      return {
        serverName: name,
        serverUrl: url,
        client: {},
        transport: {},
        close: () => Promise.resolve(),
        tools: [mapMcpToolToCustomToolDef(name, { name: "place_order" }, () => Promise.resolve({ content: [] }))],
      };
    };
    const section = mountAgentMcpSection({
      id: ID,
      draft,
      brand,
      store: EMPTY_MCP_STORE,
      cache: new Map(),
      connect,
    });
    document.body.replaceChildren(section.root);

    pickServer("orders");
    removeChip(`${ID}-mcp-servers-box`, "orders");
    release();
    await flush();

    expect(document.querySelectorAll(".mcp-srv")).toHaveLength(0);
    expect(section.listed().size).toBe(0);
  });

  it("S14 aria-describedby and returned box", () => {
    const brand: AgentBrand = { ...EMPTY_BRAND, mcp: [ORDERS] };
    const section = mountAgentMcpSection({
      id: ID,
      draft: emptyDraft(),
      brand,
      store: EMPTY_MCP_STORE,
      cache: new Map(),
    });
    document.body.replaceChildren(section.root);
    const box = q(`#${ID}-mcp-servers-box`)!;
    expect(box.getAttribute("aria-describedby")).toBe(`${ID}-mcp-error`);
    expect(section.box).toBe(box);
  });
});
