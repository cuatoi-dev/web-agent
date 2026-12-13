import { connectMcpClient, sanitizeServerName, skipOutputValidation } from "@cuatoi/web-agent-mcp";
import { defaultKeyVault } from "./key-vault";
import { originPattern } from "./origin";
import { AGENT_EDITS_KEY, USER_AGENTS_KEY } from "./agent-store";
import type { AgentBrand, BrandAgent, BrandMcpServer, KeyVault } from "./types";
import type {
  McpConnectFn,
  McpServerDraft,
  McpServerDraftErrors,
  McpStorage,
  McpStore,
  McpTestParams,
  McpTestResult,
  McpToolListResult,
  UserMcpServer,
} from "./mcp-store.types";

export const MCP_SERVERS_KEY = "mcpServers";
export const MCP_BRAND_KEYS_KEY = "mcpBrandKeys";

export const MCP_NAME_REQUIRED_ERROR = "Enter a name.";
export const MCP_NAME_DUPLICATE_ERROR = "A server with this name already exists.";
export const MCP_URL_INVALID_ERROR = "Enter a URL that starts with http:// or https://.";

export const EMPTY_MCP_STORE: McpStore = {
  servers: [],
  brandKeys: {},
};

export const chromeMcpStorage: McpStorage = {
  get: (keys) => chrome.storage.local.get(keys),
  set: (items) => chrome.storage.local.set(items),
};

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function parseHeaders(raw: unknown): Record<string, string> {
  if (!isRecord(raw)) return {};
  const out: Record<string, string> = {};
  for (const [k, v] of Object.entries(raw)) {
    if (k.trim() !== "" && typeof v === "string") out[k] = v;
  }
  return out;
}

/** Tolerant read of `mcpServers` and `mcpBrandKeys` from chrome.storage.local.
 *  Malformed entries are skipped; keys are opened via `vault` when provided. */
export async function readMcpStore(
  storage: McpStorage = chromeMcpStorage,
  vault: KeyVault | null = defaultKeyVault(),
): Promise<McpStore> {
  const got = await storage.get([MCP_SERVERS_KEY, MCP_BRAND_KEYS_KEY]);
  const rawServers = got[MCP_SERVERS_KEY];
  const rawBrandKeys = got[MCP_BRAND_KEYS_KEY];

  const servers: UserMcpServer[] = [];
  if (Array.isArray(rawServers)) {
    for (const item of rawServers) {
      if (
        isRecord(item)
        && typeof item.id === "string" && item.id.length > 0
        && typeof item.name === "string" && item.name.trim().length > 0
        && typeof item.url === "string" && item.url.trim().length > 0
      ) {
        servers.push({
          id: item.id,
          name: item.name,
          description: typeof item.description === "string" ? item.description : "",
          url: item.url,
          apiKey: typeof item.apiKey === "string" ? item.apiKey : "",
          headers: parseHeaders(item.headers),
        });
      }
    }
  }

  const brandKeys: Record<string, string> = {};
  if (isRecord(rawBrandKeys)) {
    for (const [name, key] of Object.entries(rawBrandKeys)) {
      if (typeof key === "string" && key.length > 0) brandKeys[name] = key;
    }
  }

  if (vault === null) return { servers, brandKeys };
  for (const s of servers) {
    if (s.apiKey !== "") s.apiKey = await vault.open(s.apiKey);
  }
  for (const name of Object.keys(brandKeys)) {
    const opened = await vault.open(brandKeys[name]);
    if (opened === "") delete brandKeys[name];
    else brandKeys[name] = opened;
  }
  return { servers, brandKeys };
}

/** The two stored records, with every non-empty key sealed. */
async function sealStore(
  store: McpStore,
  vault: KeyVault,
): Promise<{ servers: UserMcpServer[]; brandKeys: Record<string, string> }> {
  const servers: UserMcpServer[] = [];
  for (const s of store.servers) {
    servers.push({
      id: s.id,
      name: s.name,
      description: s.description,
      url: s.url,
      apiKey: s.apiKey ? await vault.seal(s.apiKey) : "",
      headers: { ...s.headers },
    });
  }
  const brandKeys: Record<string, string> = {};
  for (const [name, key] of Object.entries(store.brandKeys)) {
    const trimmed = key.trim();
    if (trimmed !== "") {
      brandKeys[name] = await vault.seal(trimmed);
    }
  }
  return { servers, brandKeys };
}

/** Seals all non-empty API keys via `vault` and writes both keys in one `storage.set`. */
export async function writeMcpStore(
  store: McpStore,
  storage: McpStorage = chromeMcpStorage,
  vault: KeyVault | null = defaultKeyVault(),
): Promise<void> {
  if (vault === null) {
    throw new Error("writeMcpStore must run in an extension page");
  }
  const sealed = await sealStore(store, vault);
  await storage.set({
    [MCP_SERVERS_KEY]: sealed.servers,
    [MCP_BRAND_KEYS_KEY]: sealed.brandKeys,
  });
}

export function saveUserMcpServer(store: McpStore, server: UserMcpServer): McpStore {
  const idx = store.servers.findIndex((s) => s.id === server.id);
  const servers =
    idx >= 0
      ? store.servers.map((s, i) => (i === idx ? server : s))
      : [...store.servers, server];
  return { ...store, servers };
}

export function deleteUserMcpServer(store: McpStore, id: string): McpStore {
  return { ...store, servers: store.servers.filter((s) => s.id !== id) };
}

/**
 * Seals `next` and, when `detachName` is defined, removes `detachName` from
 * every stored agent choice in ONE `chrome.storage.local.set`: `mcpServers`,
 * `mcpBrandKeys`, `agentEdits`, and `userAgents`.
 */
async function writeStoreAndDetach(
  next: McpStore,
  detachName: string | undefined,
  storage: McpStorage,
  vault: KeyVault,
): Promise<McpStore> {
  const sealed = await sealStore(next, vault);
  const items: Record<string, unknown> = {
    [MCP_SERVERS_KEY]: sealed.servers,
    [MCP_BRAND_KEYS_KEY]: sealed.brandKeys,
  };
  if (detachName !== undefined) {
    const got = await storage.get([AGENT_EDITS_KEY, USER_AGENTS_KEY]);
    const rawEdits = got[AGENT_EDITS_KEY];
    if (isRecord(rawEdits)) {
      const edits: Record<string, unknown> = { ...rawEdits };
      let changed = false;
      for (const [agentId, entry] of Object.entries(edits)) {
        if (!isRecord(entry) || !isRecord(entry.mcp)) continue;
        if (!Object.prototype.hasOwnProperty.call(entry.mcp, detachName)) continue;
        const mcp = { ...entry.mcp };
        delete mcp[detachName];
        edits[agentId] = { ...entry, mcp };
        changed = true;
      }
      if (changed) items[AGENT_EDITS_KEY] = edits;
    }
    const rawUsers = got[USER_AGENTS_KEY];
    if (Array.isArray(rawUsers)) {
      let changed = false;
      const users = rawUsers.map((entry: unknown) => {
        if (!isRecord(entry) || !isRecord(entry.mcp)) return entry;
        if (!Object.prototype.hasOwnProperty.call(entry.mcp, detachName)) return entry;
        const mcp = { ...entry.mcp };
        delete mcp[detachName];
        changed = true;
        return { ...entry, mcp };
      });
      if (changed) items[USER_AGENTS_KEY] = users;
    }
  }
  await storage.set(items);
  return next;
}

/**
 * Deletes one user server and removes its name from every stored agent choice,
 * in ONE `chrome.storage.local.set`: `mcpServers`, `mcpBrandKeys`,
 * `agentEdits` and `userAgents`. Returns the new store so the caller can repaint
 * without a second write.
 */
export async function deleteUserMcpServerAndDetach(
  store: McpStore,
  id: string,
  storage: McpStorage,
  vault: KeyVault | null = defaultKeyVault(),
): Promise<McpStore> {
  if (vault === null) {
    throw new Error("deleteUserMcpServerAndDetach must run in an extension page");
  }
  const removed = store.servers.find((s) => s.id === id);
  return writeStoreAndDetach(deleteUserMcpServer(store, id), removed?.name, storage, vault);
}

/**
 * Saves an edited user server; when its name changed, removes the old name
 * from every stored agent choice in ONE `chrome.storage.local.set`.
 */
export async function saveUserMcpServerAndDetach(
  store: McpStore,
  server: UserMcpServer,
  storage: McpStorage,
  vault: KeyVault | null = defaultKeyVault(),
): Promise<McpStore> {
  if (vault === null) {
    throw new Error("saveUserMcpServerAndDetach must run in an extension page");
  }
  const existing = store.servers.find((s) => s.id === server.id);
  const next = saveUserMcpServer(store, server);
  const oldName = existing !== undefined && existing.name !== server.name ? existing.name : undefined;
  return writeStoreAndDetach(next, oldName, storage, vault);
}

/**
 * Connects to an MCP server, lists its BARE tool names (the
 * `<sanitized server name>_` prefix stripped, the same way `testMcpServer`
 * does), and closes the session. Never throws.
 */
export async function listMcpServerTools(
  params: McpTestParams,
  connect: McpConnectFn = connectMcpClient,
): Promise<McpToolListResult> {
  const effectiveName = params.name.trim() || "mcp";
  const apiKey = params.apiKey?.trim() ?? "";
  const headers = params.headers && Object.keys(params.headers).length > 0 ? params.headers : undefined;
  try {
    const session = await connect(effectiveName, params.url.trim(), {
      ...(apiKey ? { apiKey } : {}),
      ...(headers ? { headers } : {}),
      jsonSchemaValidator: skipOutputValidation,
    });
    try {
      const prefix = `${sanitizeServerName(effectiveName)}_`;
      const tools = session.tools.map((t) =>
        t.name.startsWith(prefix) ? t.name.slice(prefix.length) : t.name,
      );
      return { ok: true, tools };
    } finally {
      try {
        await session.close();
      } catch {
        // Ignore close errors after the tools were already read.
      }
    }
  } catch (err: unknown) {
    return { ok: false, reason: err instanceof Error ? err.message : String(err) };
  }
}

/** The user's servers in the shape `brandMcpProviders` takes. A user server is
 *  never `required`: a failure is a notice, not a startup error. */
export function userServersAsBrand(servers: readonly UserMcpServer[]): BrandMcpServer[] {
  return servers.map((s) => ({
    name: s.name,
    description: s.description,
    url: s.url,
    required: false,
    apiKey: s.apiKey,
    headers: s.headers,
  }));
}

export function setMcpBrandKey(store: McpStore, serverName: string, key: string): McpStore {
  const next = { ...store.brandKeys };
  const trimmed = key.trim();
  if (trimmed === "") delete next[serverName];
  else next[serverName] = trimmed;
  return { ...store, brandKeys: next };
}

export function validateMcpServerDraft(
  draft: McpServerDraft,
  brandNames: readonly string[],
  userServers: readonly UserMcpServer[],
  editingId?: string,
): McpServerDraftErrors {
  const errors: McpServerDraftErrors = {};
  const name = draft.name.trim();
  if (name === "") {
    errors.name = MCP_NAME_REQUIRED_ERROR;
  } else if (
    brandNames.includes(name)
    || userServers.some((s) => s.name === name && s.id !== editingId)
  ) {
    errors.name = MCP_NAME_DUPLICATE_ERROR;
  }
  if (originPattern(draft.url.trim()) === null) {
    errors.url = MCP_URL_INVALID_ERROR;
  }
  return errors;
}

export function headersFromDraftRows(rows: readonly { name: string; value: string }[]): Record<string, string> {
  const out: Record<string, string> = {};
  for (const r of rows) {
    const k = r.name.trim();
    if (k !== "") out[k] = r.value.trim();
  }
  return out;
}

export function buildUserMcpServer(
  draft: McpServerDraft,
  newId: () => string = () => crypto.randomUUID(),
): UserMcpServer {
  return {
    id: draft.id ?? newId(),
    name: draft.name.trim(),
    description: draft.description.trim(),
    url: draft.url.trim(),
    apiKey: draft.apiKey.trim(),
    headers: headersFromDraftRows(draft.headers),
  };
}

/** Connects to an MCP server with CSP-safe validator, lists bare tool names,
 *  and closes the session. Never throws; returns `{ ok, text }`. */
export async function testMcpServer(
  params: McpTestParams,
  connect: McpConnectFn = connectMcpClient,
): Promise<McpTestResult> {
  const effectiveName = params.name.trim() || "mcp";
  const apiKey = params.apiKey?.trim() ?? "";
  const headers = params.headers && Object.keys(params.headers).length > 0 ? params.headers : undefined;
  try {
    const session = await connect(effectiveName, params.url.trim(), {
      ...(apiKey ? { apiKey } : {}),
      ...(headers ? { headers } : {}),
      jsonSchemaValidator: skipOutputValidation,
    });
    try {
      const prefix = `${sanitizeServerName(effectiveName)}_`;
      const toolNames = session.tools.map((t) =>
        t.name.startsWith(prefix) ? t.name.slice(prefix.length) : t.name,
      );
      const suffix = toolNames.length > 0 ? ` (${toolNames.join(", ")})` : "";
      return { ok: true, text: `Connected: ${toolNames.length} tools${suffix}` };
    } finally {
      try {
        await session.close();
      } catch {
        // Ignore close errors after tools were already listed.
      }
    }
  } catch (err: unknown) {
    const reason = err instanceof Error ? err.message : String(err);
    return {
      ok: false,
      text: `Could not connect: ${reason}. Check the URL and the key.`,
    };
  }
}

export function brandKeyStateText(
  server: BrandMcpServer,
  brandKeys: Readonly<Record<string, string>>,
): string {
  if ((brandKeys[server.name] ?? "").trim() !== "") return "Key: set by you";
  if ((server.apiKey ?? "").trim() !== "") return "Key: brand default";
  return "No key";
}

export function userKeyStateText(server: UserMcpServer): string {
  return server.apiKey.trim() !== "" ? "Key: set by you" : "No key";
}

export function usedByText(serverName: string, agents: readonly BrandAgent[]): string {
  const names = agents
    .filter((a) => Object.prototype.hasOwnProperty.call(a.mcp, serverName))
    .map((a) => a.displayName);
  return names.length > 0 ? `Used by: ${names.join(", ")}` : "Used by: no agent yet";
}

export function brandServerNames(brand: AgentBrand): string[] {
  return brand.mcp.map((s) => s.name);
}
