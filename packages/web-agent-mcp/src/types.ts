import type { CustomToolDef } from "@cuatoi/web-agent-core";
import type { jsonSchemaValidator } from "@modelcontextprotocol/sdk/validation/types.js";

export interface McpClientSession {
  serverName: string;
  serverUrl: string;
  tools: CustomToolDef[];
  client: unknown;
  transport: unknown;
  close: () => Promise<void>;
}

export interface ConnectMcpOptions {
  clientName?: string;
  clientVersion?: string;
  timeoutMs?: number;
  fetch?: typeof fetch;
  /** Bearer token sent as `Authorization: Bearer <apiKey>`. Overrides any `Authorization` key in `headers`. */
  apiKey?: string;
  /** Extra HTTP headers attached to every request sent to the MCP server. */
  headers?: Record<string, string>;
  /** Custom JSON Schema validator for tool `outputSchema` validation. Defaults to the SDK's AJV validator. */
  jsonSchemaValidator?: jsonSchemaValidator;
}

export interface McpToolInfo {
  name: string;
  description?: string;
  inputSchema?: Record<string, unknown>;
}

export interface McpContentBlock {
  type: string;
  text?: string;
  data?: string;
  mimeType?: string;
  [key: string]: unknown;
}

export interface McpCallToolResult {
  content?: McpContentBlock[];
  isError?: boolean;
  [key: string]: unknown;
}

/**
 * One remote MCP server a host wants the agent to use.
 *
 * The first four fields (`name`, `description`, `url`, `required`) are required
 * on purpose: `required` has **no default**, so a host must state its degrade
 * intent explicitly rather than inherit one.
 *
 * `url` may be relative (e.g. "/mcp"); it is resolved against the page URL by
 * {@link resolveMcpServerUrl}. A same-origin relative path avoids CORS entirely.
 *
 * Servers are connected at session start by the core tool-provider runner.
 * Assigning a new `toolProviders` array later closes these clients and
 * connects the new list.
 */
export interface McpServerConfig {
  /** Short id; also the tool-name prefix after sanitization ("cat-store" → "cat_store_"). */
  name: string;
  /** What this group of tools is for. Surfaced to the model as a tool guideline. */
  description: string;
  /** Streamable-HTTP MCP endpoint. Absolute, or relative to the page URL. */
  url: string;
  /** true → a connect/discover failure is a hard startup error. false → logged and skipped. */
  required: boolean;
  /** Optional Bearer token sent as `Authorization: Bearer <apiKey>`. Overrides shared options and any `Authorization` header. */
  apiKey?: string;
  /** Optional extra HTTP headers sent on every request to this server. Merged over shared options. */
  headers?: Record<string, string>;
}
