/**
 * The agent editor's "MCP servers" block: one row per server (brand servers
 * first, then the user's), a checkbox per row, and a tool list per ticked row.
 *
 * The block never copies the draft: a tick writes straight into
 * `draft.mcp[server]`, the same way every other editor control writes into the
 * draft. Listing tools connects once per server per editor open, through the
 * cache the caller supplies.
 */
import { listMcpServerTools } from "./mcp-store";
import type { AgentMcpSection, AgentMcpSectionOptions } from "./agent-editor.types";
import type { BrandMcpServer, McpToolChoice } from "./brand-mcp.types";
import type { McpToolListResult } from "./mcp-store.types";

export const MCP_SECTION_TITLE = "MCP servers";
export const MCP_EMPTY_TEXT = "No MCP servers.";
export const MCP_ADD_LINK = "Add one on the MCP tab.";
export const MCP_ALL_TOOLS_LABEL = "All tools (*)";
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

/** The bare names the choice keeps, in the server's own order. */
function chosenTools(listed: string[], choice: McpToolChoice): string[] {
  return choice.tools === "*"
    ? listed.filter((t) => !(choice.excludeTools ?? []).includes(t))
    : listed.filter((t) => (choice.tools ?? []).includes(t));
}

export function mountAgentMcpSection(opts: AgentMcpSectionOptions): AgentMcpSection {
  const { draft, brand, store } = opts;
  const prefix = `${opts.id}-mcp`;

  const root = el("div", "edit-mcp");
  const box = el("div", "edit-mcp-box");
  box.id = prefix;
  box.tabIndex = -1; // focusable for showErrors(); never in the tab order
  root.append(el("div", "edit-mcp-title", MCP_SECTION_TITLE), box);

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

  if (servers.length === 0) {
    const note = el("p", "edit-mcp-empty", MCP_EMPTY_TEXT);
    if (opts.onOpenMcpTab) {
      const link = el("button", "btn link edit-mcp-open", MCP_ADD_LINK);
      link.type = "button";
      link.addEventListener("click", () => opts.onOpenMcpTab?.());
      note.append(" ", link);
    }
    box.append(note);
    return { root, box };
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

  const renderTools = (name: string, toolsBox: HTMLElement, result: McpToolListResult): void => {
    toolsBox.replaceChildren();
    if (!result.ok) {
      toolsBox.append(el("span", "mcp-tool-error", mcpListError(result.reason)));
      return;
    }
    const choices = draft.mcp;
    const choice = choices[name];
    if (choice === undefined) return; // unticked while the connect was pending
    const listed = result.tools;
    const allOn = choice.tools === "*";
    const shown = chosenTools(listed, choice);

    const allRow = el("label", "mcp-tool");
    const allBox = document.createElement("input");
    allBox.type = "checkbox";
    allBox.className = "mcp-all";
    allBox.checked = allOn;
    allRow.append(allBox, document.createTextNode(` ${MCP_ALL_TOOLS_LABEL}`));

    const toolRows: HTMLLabelElement[] = listed.map((tool) => {
      const row = el("label", "mcp-tool");
      const input = document.createElement("input");
      input.type = "checkbox";
      input.dataset.tool = tool;
      input.checked = shown.includes(tool);
      input.disabled = allOn;
      input.addEventListener("change", () => {
        const current = choices[name];
        if (current === undefined || current.tools === "*") return;
        current.tools = listed.filter((t) =>
          t === tool ? input.checked : (current.tools ?? []).includes(t));
      });
      row.append(input, document.createTextNode(` ${tool}`));
      return row;
    });

    allBox.addEventListener("change", () => {
      const current = choices[name];
      if (current === undefined) return;
      if (allBox.checked) {
        choices[name] = { tools: "*", excludeTools: [] };
      } else {
        choices[name] = { tools: chosenTools(listed, current), excludeTools: [] };
      }
      renderTools(name, toolsBox, result); // repaint the rows from the new choice
    });

    toolsBox.append(allRow, ...toolRows);
  };

  // Re-lists one server's tools once the connect settles. The block may be
  // gone by then (the card was repainted), which is why it is checked.
  const fill = async (name: string, toolsBox: HTMLElement): Promise<void> => {
    const result = await listTools(name);
    if (!toolsBox.isConnected) return;
    renderTools(name, toolsBox, result);
  };

  for (const { server, brand: isBrand } of servers) {
    const row = el("div", "mcp-srv");
    row.dataset.mcpName = server.name;
    row.dataset.mcpKind = isBrand ? "brand" : "user";

    const head = el("label", "mcp-srv-head");
    const check = document.createElement("input");
    check.type = "checkbox";
    check.className = "mcp-srv-check";
    check.checked = Object.prototype.hasOwnProperty.call(draft.mcp, server.name);
    const badge = el("span", isBrand ? "mcp-badge brand" : "mcp-badge",
      isBrand ? MCP_BRAND_BADGE : MCP_MINE_BADGE);
    head.append(check, el("span", "mcp-name", server.name), badge);

    const toolsBox = el("div", "mcp-tools");
    row.append(head, toolsBox);

    check.addEventListener("change", () => {
      if (check.checked) {
        draft.mcp[server.name] = { tools: "*", excludeTools: [] };
        toolsBox.replaceChildren(el("span", "mcp-tool-error", MCP_LISTING_TEXT));
        void fill(server.name, toolsBox);
      } else {
        delete draft.mcp[server.name];
        toolsBox.replaceChildren();
      }
    });

    box.append(row);
    if (check.checked) {
      toolsBox.append(el("span", "mcp-tool-error", MCP_LISTING_TEXT));
      void fill(server.name, toolsBox);
    }
  }

  return { root, box };
}
