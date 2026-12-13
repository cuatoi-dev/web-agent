// The shapes for brand MCP servers: plugin.yml `mcp`, an agent file's `mcp`
// key, and the options of brand-mcp.ts. Its own file per
// `wa/types-in-types-file`, because types.ts is close to the 500-line cap.

import type { ConnectMcpOptions, McpClientSession } from "@cuatoi/web-agent-mcp";

/** One remote MCP server from plugin.yml `mcp`. The same fields as
 *  `McpServerConfig` in @cuatoi/web-agent-mcp, so it passes to
 *  `mcpToolProviders` as it is. */
export interface BrandMcpServer {
  name: string;
  description: string;
  url: string;
  required: boolean;
  /** Sent as `Authorization: Bearer <apiKey>`. Ships in brand.json. */
  apiKey?: string;
  headers?: Record<string, string>;
}

/** Which tools of one server an agent gets. Names are without the
 *  `<server>_` prefix. */
export interface McpToolChoice {
  tools: "*" | string[];
  excludeTools: string[];
}

/** Options for `brandMcpProviders` (brand-mcp.ts). */
export interface BrandMcpProviderOptions {
  /** Test seam: replaces the network connect. Defaults to
   *  `connectMcpClient` inside `mcpToolProviders`. */
  connect?: (name: string, url: string, options?: ConnectMcpOptions) => Promise<McpClientSession>;
  /** Opened user key overrides per brand server name (`mcpBrandKeys`). */
  brandKeys?: Readonly<Record<string, string>>;
  /** The user's own servers, already key-opened (`userServersAsBrand`). A
   *  server whose name a brand server already uses is ignored: the brand wins. */
  userServers?: readonly BrandMcpServer[];
}
