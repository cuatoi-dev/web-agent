import { connectMcpClient, sanitizeServerName, skipOutputValidation } from "@cuatoi/web-agent-mcp";
import { defaultKeyVault } from "./key-vault";
import { originPattern } from "./origin";
import type { AgentBrand, BrandAgent, BrandMcpServer, KeyVault } from "./types";
import type {
  McpConnectFn,
  McpServerDraft,
  McpServerDraftErrors,
  McpStorage,
  McpStore,
  McpTestParams,
  McpTestResult,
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

/** Seals all non-empty API keys via `vault` and writes both keys in one `storage.set`. */
export async function writeMcpStore(
  store: McpStore,
  storage: McpStorage = chromeMcpStorage,
  vault: KeyVault | null = defaultKeyVault(),
): Promise<void> {
  if (vault === null) {
    throw new Error("writeMcpStore must run in an extension page");
  }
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
  await storage.set({
    [MCP_SERVERS_KEY]: servers,
    [MCP_BRAND_KEYS_KEY]: brandKeys,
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
