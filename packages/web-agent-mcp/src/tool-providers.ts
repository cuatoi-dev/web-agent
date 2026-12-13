import type { CustomToolDef, ToolProvider } from "@cuatoi/web-agent-core";
import { connectMcpClient } from "./client.js";
import type {
  ConnectMcpOptions,
  McpClientSession,
  McpServerConfig,
} from "./types.js";

export type { McpServerConfig } from "./types.js";

/**
 * Merge server headers over shared headers. HTTP header names ignore letter
 * case, so a server value replaces a shared value whose name differs only in
 * case.
 */
function mergeHeaders(
  shared?: Record<string, string>,
  server?: Record<string, string>,
): Record<string, string> {
  const result: Record<string, string> = { ...(shared ?? {}) };
  for (const [name, value] of Object.entries(server ?? {})) {
    const lower = name.toLowerCase();
    for (const key of Object.keys(result)) {
      if (key.toLowerCase() === lower) {
        delete result[key];
      }
    }
    result[name] = value;
  }
  return result;
}

/**
 * Build one {@link ToolProvider} per configured MCP server, for
 * `SessionConfig.toolProviders`.
 *
 * Each provider carries its server's `name` and `required`, connects in `load()`,
 * stamps the server's prompt snippet on every tool it returns, and closes the
 * session in `dispose()`. Concurrency, the `required` degrade rule, and
 * dispose-on-required-failure are handled by core's runner.
 */
export function mcpToolProviders(
  servers: McpServerConfig[],
  options?: ConnectMcpOptions & {
    /** Test seam: overrides the network call. Defaults to `connectMcpClient`. */
    connect?: typeof connectMcpClient;
  },
): ToolProvider[] {
  const connect = options?.connect ?? connectMcpClient;
  return servers.map((server): ToolProvider => {
    let session: McpClientSession | undefined;
    return {
      name: server.name,
      label: `MCP server "${server.name}"`,
      required: server.required,
      async load(): Promise<CustomToolDef[]> {
        const hasHeaders =
          options?.headers !== undefined || server.headers !== undefined;
        const mergedApiKey = server.apiKey ?? options?.apiKey;
        const connectOptions: ConnectMcpOptions | undefined =
          options !== undefined ||
          mergedApiKey !== undefined ||
          hasHeaders
            ? {
                ...options,
                ...(mergedApiKey !== undefined ? { apiKey: mergedApiKey } : {}),
                ...(hasHeaders
                  ? {
                      headers: mergeHeaders(options?.headers, server.headers),
                    }
                  : {}),
              }
            : undefined;
        session = await connect(server.name, server.url, connectOptions);
        // Identical snippet on every tool from this server: buildSystemPromptParts
        // (core prompt/system-prompt.ts) de-duplicates identical snippet strings
        // via its `arr.indexOf(val) === i` filter, so this yields exactly one
        // "# Tool guidelines" line per server.
        const snippet = `${server.name} (MCP server) — ${server.description}`;
        return session.tools.map((t) => ({ ...t, promptSnippet: snippet }));
      },
      async dispose(): Promise<void> {
        const s = session;
        session = undefined;
        if (s) await s.close();
      },
    };
  });
}
