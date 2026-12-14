/**
 * The agent editor's "MCP servers" section: one chip combobox that picks the
 * servers (brand servers under "Brand", the user's under "Mine"), then one
 * block per selected server with its own Tools and Excluded tools comboboxes,
 * wired the same way as the editor's own Tools fields (agent-edit-form.ts).
 *
 * The section never copies the draft: every change writes straight into
 * `draft.mcp[server]`. Listing tools connects once per server per editor
 * open, through the cache the caller supplies.
 */
import { listMcpServerTools } from "./mcp-store";
import { mountMultiSelect } from "./multi-select";
import type { AgentMcpSection, AgentMcpSectionOptions } from "./agent-editor.types";
import type { BrandMcpServer } from "./brand-mcp.types";
import type { McpToolListResult } from "./mcp-store.types";
import type { MultiSelectGroup } from "./multi-select.types";

export const MCP_SECTION_TITLE = "MCP servers";
export const MCP_EMPTY_TEXT = "No MCP servers.";
export const MCP_ADD_LINK = "Add one on the MCP tab.";
export const MCP_ALL_TOOLS_LABEL = "All tools (*)";
export const MCP_ALL_TOOLS_HINT = "includes tools added later";
export const MCP_TOOLS_LABEL = "Tools";
export const MCP_EXCLUDED_TOOLS_LABEL = "Excluded tools";
export const MCP_EXCLUDE_HINT = "Used only when All tools (*) is selected.";
export const MCP_BRAND_BADGE = "Brand";
export const MCP_MINE_BADGE = "Mine";
export const MCP_LISTING_TEXT = "Listing tools…";
export const mcpListError = (reason: string): string =>
  `Could not list tools: ${reason}. Your choice is kept.`;

function el<K extends keyof HTMLElementTagNameMap>(
  tag: K, className = "", text = "",
): HTMLElementTagNameMap[K] {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text) node.textContent = text;
  return node;
}

const hasOwn = (o: object, key: string): boolean => Object.prototype.hasOwnProperty.call(o, key);

export function mountAgentMcpSection(opts: AgentMcpSectionOptions): AgentMcpSection {
  const { draft, brand, store } = opts;
  const prefix = `${opts.id}-mcp`;
  const root = el("div", "edit-mcp");

  const brandServers = brand.mcp ?? [];
  const brandNames = new Set(brandServers.map((s) => s.name));
  const servers: { server: BrandMcpServer; brand: boolean }[] = [
    ...brandServers.map((server) => ({ server, brand: true })),
    ...store.servers
      .filter((s) => !brandNames.has(s.name))
      .map((s) => ({
        server: {
          name: s.name, description: s.description, url: s.url,
          required: false, apiKey: s.apiKey, headers: s.headers,
        },
        brand: false,
      })),
  ];
  // Server order: brand servers in brand order, then the user's in store order.
  const order = servers.map((s) => s.server.name);
  const known = new Set(order);

  // Open-time cleanup: a stored server that is neither a brand nor a user
  // server is dropped from the DRAFT only. Storage changes on Save; Cancel
  // leaves it as it was.
  for (const name of Object.keys(draft.mcp)) {
    if (!known.has(name)) delete draft.mcp[name];
  }

  // server name → the tool names it listed this editor open. No entry while
  // listing, or when listing failed: pruneMcpOnSave keeps that choice as is.
  const listed = new Map<string, string[]>();

  if (servers.length === 0) {
    const box = el("div", "edit-mcp-box");
    box.id = prefix;
    box.tabIndex = -1; // focusable for showErrors(); never in the tab order
    root.append(el("div", "edit-mcp-title", MCP_SECTION_TITLE), box);
    const note = el("p", "edit-mcp-empty", MCP_EMPTY_TEXT);
    if (opts.onOpenMcpTab) {
      const link = el("button", "btn link edit-mcp-open", MCP_ADD_LINK);
      link.type = "button";
      link.addEventListener("click", () => opts.onOpenMcpTab?.());
      note.append(" ", link);
    }
    box.append(note);
    return { root, box, listed: () => listed };
  }

  const listTools = (name: string): Promise<McpToolListResult> => {
    const cached = opts.cache.get(name);
    if (cached !== undefined) return cached;
    const found = servers.find((s) => s.server.name === name);
    const server = found?.server;
    if (server === undefined) return Promise.resolve({ ok: true, tools: [] });
    // The MCP tab's Key button stores an override for a brand server; listing
    // uses it too, the same way the MCP tab's own Test does.
    const override = (store.brandKeys[name] ?? "").trim();
    const pending = listMcpServerTools(
      {
        name: server.name,
        url: server.url,
        apiKey: override !== "" ? override : (server.apiKey ?? ""),
        headers: server.headers,
      },
      opts.connect,
    );
    opts.cache.set(name, pending);
    return pending;
  };

  const selectedNames = (): string[] => order.filter((n) => hasOwn(draft.mcp, n));

  // Mounts (or mounts again) one server's two tool comboboxes into `slot`.
  // multi-select builds its option rows at mount, so the pickers are mounted
  // again once the tool list arrives.
  const mountPickers = (name: string, index: number, slot: HTMLElement, tools: string[], enabled: boolean): void => {
    const choice = draft.mcp[name];
    if (choice === undefined) return;
    const groups: MultiSelectGroup[] = [{ heading: null, names: tools }];
    const excluded = mountMultiSelect({
      id: `${prefix}-${index}-exclude`,
      label: MCP_EXCLUDED_TOOLS_LABEL,
      groups,
      allOption: null,
      value: choice.excludeTools,
      disabled: !enabled || choice.tools !== "*",
      filter: true,
      onChange: (v) => {
        choice.excludeTools = v === "*" ? [] : v;
      },
    });
    const toolsPicker = mountMultiSelect({
      id: `${prefix}-${index}-tools`,
      label: MCP_TOOLS_LABEL,
      groups,
      allOption: { label: MCP_ALL_TOOLS_LABEL, hint: MCP_ALL_TOOLS_HINT },
      value: choice.tools,
      disabled: !enabled,
      filter: true,
      onChange: (v) => {
        choice.tools = v;
        if (v === "*") {
          excluded.setDisabled(false);
        } else {
          choice.excludeTools = [];
          excluded.setValue([]);
          excluded.setDisabled(true);
        }
      },
    });
    excluded.root.append(el("p", "hint", MCP_EXCLUDE_HINT));
    slot.replaceChildren(toolsPicker.root, excluded.root);
  };

  const blocksEl = el("div", "edit-mcp-blocks");
  const blocks = new Map<string, HTMLElement>();

  const fill = async (name: string, index: number, block: HTMLElement, slot: HTMLElement, note: HTMLElement): Promise<void> => {
    const result = await listTools(name);
    if (blocks.get(name) !== block) return; // removed (or removed and added again) meanwhile
    if (!result.ok) {
      // The pickers stay read-only with the stored chips (user decision).
      note.textContent = mcpListError(result.reason);
      return;
    }
    listed.set(name, result.tools);
    note.remove();
    mountPickers(name, index, slot, result.tools, true);
  };

  const createBlock = (name: string): HTMLElement => {
    const index = order.indexOf(name);
    const isBrand = servers.find((s) => s.server.name === name)?.brand === true;
    const block = el("div", "mcp-srv");
    block.dataset.mcpName = name;
    block.dataset.mcpKind = isBrand ? "brand" : "user";
    const head = el("div", "mcp-srv-head");
    head.append(
      el("span", "mcp-name", name),
      el("span", isBrand ? "mcp-badge brand" : "mcp-badge", isBrand ? MCP_BRAND_BADGE : MCP_MINE_BADGE),
    );
    const slot = el("div", "mcp-pickers");
    const note = el("p", "mcp-tool-error", MCP_LISTING_TEXT);
    block.append(head, slot, note);
    mountPickers(name, index, slot, [], false); // shows the stored chips, disabled
    blocks.set(name, block);
    void fill(name, index, block, slot, note);
    return block;
  };

  // Adds a block per newly selected server, removes the blocks of servers no
  // longer selected, and keeps server order (Brand first, then Mine).
  const syncBlocks = (): void => {
    const selected = selectedNames();
    for (const [name, block] of [...blocks]) {
      if (!selected.includes(name)) {
        block.remove();
        blocks.delete(name);
      }
    }
    for (const name of selected) {
      blocksEl.append(blocks.get(name) ?? createBlock(name)); // append moves an existing block
    }
  };

  const brandList = servers.filter((s) => s.brand).map((s) => s.server.name);
  const mineList = servers.filter((s) => !s.brand).map((s) => s.server.name);
  const serverGroups: MultiSelectGroup[] = [];
  if (brandList.length > 0) serverGroups.push({ heading: MCP_BRAND_BADGE, names: brandList });
  if (mineList.length > 0) serverGroups.push({ heading: MCP_MINE_BADGE, names: mineList });

  const serverPicker = mountMultiSelect({
    id: `${prefix}-servers`,
    label: MCP_SECTION_TITLE,
    groups: serverGroups,
    allOption: null,
    value: selectedNames(),
    disabled: false,
    filter: false,
    onChange: (v) => {
      const value = v === "*" ? [] : v; // never "*": there is no All row
      for (const n of value) {
        if (!hasOwn(draft.mcp, n)) draft.mcp[n] = { tools: "*", excludeTools: [] };
      }
      for (const n of Object.keys(draft.mcp)) {
        if (!value.includes(n)) delete draft.mcp[n];
      }
      syncBlocks();
    },
  });
  serverPicker.box.setAttribute("aria-describedby", `${opts.id}-mcp-error`);

  root.append(serverPicker.root, blocksEl);
  syncBlocks();
  return { root, box: serverPicker.box, listed: () => listed };
}
