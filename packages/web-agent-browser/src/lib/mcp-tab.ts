import { originPattern } from "./origin";
import { PERMISSION_DENIED_ERROR } from "./provider-form-rules";
import { brandKeyStateText, testMcpServer, usedByText, userKeyStateText } from "./mcp-store";
import type { AgentBrand, BrandAgent } from "./types";
import type { McpStore, McpTabCallbacks, McpTestResult } from "./mcp-store.types";

export const MCP_LOCKED_TITLE = "Your organization manages MCP servers";
export const MCP_LOCKED_NOTE =
  "Your organization manages the MCP servers. You can set a key, and choose servers and tools for each agent.";
export const MCP_UNLOCKED_NOTE =
  "To choose which agent uses a server, and which tools, edit the agent on the Agents tab.";

function el<K extends keyof HTMLElementTagNameMap>(tag: K, className = "", text = ""): HTMLElementTagNameMap[K] {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text) node.textContent = text;
  return node;
}

function button(className: string, text: string, onClick: () => void): HTMLButtonElement {
  const btn = el("button", `btn ${className}`, text);
  btn.type = "button";
  btn.addEventListener("click", onClick);
  return btn;
}

/** One server card. `runTest` is called synchronously inside the click, so it
 *  can ask for a host permission before its first await. */
function serverCard(
  server: { name: string; url: string },
  pill: { className: string; text: string },
  keyState: string,
  usedBy: string,
  runTest: () => Promise<McpTestResult>,
  extraButtons: HTMLButtonElement[],
): HTMLDivElement {
  const card = el("div", "card");
  card.dataset.mcpName = server.name;

  const title = el("div", "card-title");
  const nameRow = el("div", "n");
  nameRow.append(el("strong", "", server.name), el("span", pill.className, pill.text));
  title.append(nameRow, el("div", "mcp-meta", `${server.url} · ${keyState}`), el("div", "mcp-meta", usedBy));

  const result = el("div", "mcp-result");
  result.setAttribute("role", "status");
  result.hidden = true;

  const test = button("mcp-test-row-btn", "Test", () => {
    const outcome = runTest();
    test.disabled = true;
    result.textContent = "Testing…";
    result.className = "mcp-result";
    result.hidden = false;
    void outcome.then(({ ok, text }) => {
      result.textContent = text;
      result.className = ok ? "mcp-result ok" : "mcp-result fail";
      test.disabled = false;
    });
  });

  const actions = el("div", "mcp-actions");
  actions.append(test, ...extraButtons);
  const head = el("div", "card-head");
  head.append(title, actions);
  card.append(head, result);
  return card;
}

/** Paints the MCP tab into `container`: brand servers (Test, Key), then the
 *  user's servers (Test, Edit, Delete). `options.lockMcp` disables Add only. */
export function renderMcpTab(
  container: HTMLElement,
  brand: AgentBrand,
  store: McpStore,
  agents: readonly BrandAgent[],
  callbacks: McpTabCallbacks,
): void {
  const locked = brand.options.lockMcp === true;
  const requestPerm =
    callbacks.requestPermission ?? ((o: string) => chrome.permissions.request({ origins: [o] }));

  const toolbar = el("div", "toolbar");
  const add = button("primary", "+ Add MCP server", () => callbacks.onAdd());
  add.id = "add-mcp-btn";
  add.disabled = locked;
  if (locked) add.title = MCP_LOCKED_TITLE;
  toolbar.append(el("h3", "", "MCP servers"), add);

  const cards = el("div", "cards");
  cards.id = "mcp-server-list";
  if (brand.mcp.length === 0 && store.servers.length === 0) {
    cards.append(el("p", "empty-note", "No MCP servers configured."));
  }

  for (const s of brand.mcp) {
    const card = serverCard(
      s,
      { className: "pill brand", text: "Brand" },
      brandKeyStateText(s, store.brandKeys),
      usedByText(s.name, agents),
      // No permission request: brand server origins are granted at install.
      () =>
        testMcpServer(
          { name: s.name, url: s.url, apiKey: store.brandKeys[s.name] || s.apiKey || "", headers: s.headers },
          callbacks.connect,
        ),
      [button("mcp-key-btn", "Key", () => callbacks.onKey(s))],
    );
    card.dataset.mcpKind = "brand";
    cards.append(card);
  }

  for (const s of store.servers) {
    const card = serverCard(
      s,
      { className: "pill", text: "Mine" },
      userKeyStateText(s),
      usedByText(s.name, agents),
      async () => {
        const origin = originPattern(s.url);
        // Called synchronously inside the click handler before awaiting.
        if (origin !== null && !(await requestPerm(origin))) {
          return { ok: false, text: PERMISSION_DENIED_ERROR };
        }
        return testMcpServer({ name: s.name, url: s.url, apiKey: s.apiKey, headers: s.headers }, callbacks.connect);
      },
      [
        button("mcp-edit-btn", "Edit", () => callbacks.onEdit(s)),
        button("danger mcp-delete-btn", "Delete", () => callbacks.onDelete(s)),
      ],
    );
    card.dataset.mcpKind = "user";
    card.dataset.mcpId = s.id;
    cards.append(card);
  }

  const note = el("p", "mcp-note", locked ? MCP_LOCKED_NOTE : MCP_UNLOCKED_NOTE);
  note.id = "mcp-note";
  container.replaceChildren(toolbar, cards, note);
}
