import type { ConnectMcpOptions, McpClientSession } from "@cuatoi/web-agent-mcp";
import type { BrandMcpServer } from "./brand-mcp.types";
import type { HeaderPair } from "./model-store.types";

/** One user-added remote MCP server stored in `chrome.storage.local` under `mcpServers`.
 *  A user server is never `required`. In storage, `apiKey` is sealed (`enc:v1:...`) or `""`. */
export interface UserMcpServer {
  id: string;
  name: string;
  description: string;
  url: string;
  apiKey: string;
  headers: Record<string, string>;
}

/** In-memory view of `mcpServers` + `mcpBrandKeys` with keys opened via the key vault. */
export interface McpStore {
  servers: UserMcpServer[];
  brandKeys: Record<string, string>;
}

/** Minimal chrome.storage.local seam for unit tests. */
export interface McpStorage {
  get(keys: string | string[]): Promise<Record<string, unknown>>;
  set(items: Record<string, unknown>): Promise<void>;
}

/** Editable form state for the Add / Edit MCP server dialog. */
export interface McpServerDraft {
  id?: string;
  name: string;
  description: string;
  url: string;
  apiKey: string;
  headers: HeaderPair[];
}

/** Field-level validation errors for `validateMcpServerDraft`. */
export interface McpServerDraftErrors {
  name?: string;
  url?: string;
}

/** Outcome of a Test connection click (dialog or row). */
export interface McpTestResult {
  ok: boolean;
  text: string;
}

/** Test seam matching `connectMcpClient`. */
export type McpConnectFn = (
  name: string,
  url: string,
  options?: ConnectMcpOptions,
) => Promise<McpClientSession>;

/** Inputs for `testMcpServer`. */
export interface McpTestParams {
  name: string;
  url: string;
  apiKey?: string;
  headers?: Record<string, string>;
}

/** Outcome of `listMcpServerTools`: bare tool names, or why they could not be read. */
export type McpToolListResult =
  | { ok: true; tools: string[] }
  | { ok: false; reason: string };

/** Options for `openMcpServerDialog`. */
export interface McpServerDialogOptions {
  server?: UserMcpServer;
  brandNames: string[];
  userServers: UserMcpServer[];
  requestPermission?: (origin: string) => Promise<boolean>;
  connect?: McpConnectFn;
  newId?: () => string;
}

/** Options for `openMcpKeyDialog`. */
export interface McpKeyDialogOptions {
  name: string;
  url: string;
}

/** Callbacks and test seams for `renderMcpTab`. */
export interface McpTabCallbacks {
  onAdd: () => void;
  onEdit: (server: UserMcpServer) => void;
  onDelete: (server: UserMcpServer) => void;
  onKey: (server: BrandMcpServer) => void;
  requestPermission?: (origin: string) => Promise<boolean>;
  connect?: McpConnectFn;
}
