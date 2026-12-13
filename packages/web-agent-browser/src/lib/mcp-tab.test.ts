// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from "vitest";
import { EMPTY_BRAND } from "./brand";
import { MCP_LOCKED_NOTE, MCP_LOCKED_TITLE, MCP_UNLOCKED_NOTE, renderMcpTab } from "./mcp-tab";
import { PERMISSION_DENIED_ERROR } from "./provider-form-rules";
import type { AgentBrand } from "./types";
import type { McpStore, McpTabCallbacks } from "./mcp-store.types";

const ORDERS = { name: "orders", description: "", url: "http://localhost:1/mcp", required: false, apiKey: "brand-key" };
const brand: AgentBrand = { ...EMPTY_BRAND, mcp: [ORDERS] };
const MINE = { id: "1", name: "notes", description: "", url: "http://localhost:2/mcp", apiKey: "", headers: {} };
const store: McpStore = { servers: [MINE], brandKeys: {} };

let panel: HTMLElement;
const okSession = () => vi.fn().mockResolvedValue({ tools: [], close: () => Promise.resolve() });
const card = (kind: "brand" | "user") => panel.querySelector<HTMLElement>(`[data-mcp-kind="${kind}"]`)!;
const click = (kind: "brand" | "user", selector: string) =>
  card(kind).querySelector<HTMLButtonElement>(selector)!.click();
const buttons = (kind: "brand" | "user") => [...card(kind).querySelectorAll("button")].map((b) => b.textContent);

function render(over: Partial<McpTabCallbacks> = {}, b: AgentBrand = brand, s: McpStore = store): McpTabCallbacks {
  const callbacks = {
    onAdd: vi.fn(),
    onEdit: vi.fn(),
    onDelete: vi.fn(),
    onKey: vi.fn(),
    requestPermission: vi.fn(() => Promise.resolve(true)),
    connect: okSession(),
    ...over,
  };
  renderMcpTab(panel, b, s, [], callbacks);
  return callbacks;
}

beforeEach(() => {
  document.body.textContent = "";
  panel = document.createElement("div");
  document.body.append(panel);
});

describe("renderMcpTab", () => {
  it("lists brand rows, then the user's rows, each with its own buttons", () => {
    render();
    const names = [...panel.querySelectorAll<HTMLElement>(".card")].map((c) => c.dataset.mcpName);
    expect(names).toEqual(["orders", "notes"]);
    expect(card("brand").querySelector(".pill")!.textContent).toBe("Brand");
    expect(card("brand").textContent).toContain("Key: brand default");
    expect(card("brand").textContent).toContain("Used by: no agent yet");
    expect(buttons("brand")).toEqual(["Test", "Key"]);
    expect(card("user").querySelector(".pill")!.textContent).toBe("Mine");
    expect(card("user").textContent).toContain("No key");
    expect(buttons("user")).toEqual(["Test", "Edit", "Delete"]);
  });

  it("unlocked: Add works and the note points to the Agents tab", () => {
    const callbacks = render();
    const add = panel.querySelector<HTMLButtonElement>("#add-mcp-btn")!;
    add.click();
    expect(callbacks.onAdd).toHaveBeenCalledOnce();
    expect(panel.querySelector("#mcp-note")!.textContent).toBe(MCP_UNLOCKED_NOTE);
  });

  it("locked: Add is disabled, Key still works", () => {
    const callbacks = render({}, { ...brand, options: { ...brand.options, lockMcp: true } });
    const add = panel.querySelector<HTMLButtonElement>("#add-mcp-btn")!;
    expect(add.disabled).toBe(true);
    expect(add.title).toBe(MCP_LOCKED_TITLE);
    expect(panel.querySelector("#mcp-note")!.textContent).toBe(MCP_LOCKED_NOTE);
    click("brand", ".mcp-key-btn");
    expect(callbacks.onKey).toHaveBeenCalledWith(ORDERS);
  });

  it("Edit and Delete pass the user server", () => {
    const callbacks = render();
    click("user", ".mcp-edit-btn");
    click("user", ".mcp-delete-btn");
    expect(callbacks.onEdit).toHaveBeenCalledWith(MINE);
    expect(callbacks.onDelete).toHaveBeenCalledWith(MINE);
  });

  it.each([
    ["the brand default", {}, "brand-key"],
    ["the user's override", { orders: "mine" }, "mine"],
  ])("brand Test sends %s and asks for no permission", async (_label, brandKeys, apiKey) => {
    const callbacks = render({}, brand, { servers: [], brandKeys });
    click("brand", ".mcp-test-row-btn");
    await vi.waitFor(() => expect(card("brand").querySelector(".mcp-result.ok")).not.toBeNull());
    expect(callbacks.connect).toHaveBeenCalledWith("orders", ORDERS.url, expect.objectContaining({ apiKey }));
    expect(callbacks.requestPermission).not.toHaveBeenCalled();
  });

  it("brand Test shows a failure in the row", async () => {
    render({ connect: vi.fn().mockRejectedValue(new Error("HTTP 503")) });
    click("brand", ".mcp-test-row-btn");
    await vi.waitFor(() => expect(card("brand").querySelector(".mcp-result.fail")!.textContent).toContain("HTTP 503"));
  });

  it("user Test asks for the permission before it connects", async () => {
    const callbacks = render();
    click("user", ".mcp-test-row-btn");
    expect(callbacks.requestPermission).toHaveBeenCalledWith("http://localhost/*");
    await vi.waitFor(() => expect(callbacks.connect).toHaveBeenCalledOnce());
  });

  it("user Test does not connect when the permission is denied", async () => {
    const callbacks = render({ requestPermission: () => Promise.resolve(false) });
    click("user", ".mcp-test-row-btn");
    await vi.waitFor(() =>
      expect(card("user").querySelector(".mcp-result.fail")!.textContent).toBe(PERMISSION_DENIED_ERROR),
    );
    expect(callbacks.connect).not.toHaveBeenCalled();
  });
});
