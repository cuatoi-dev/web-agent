import type { ToolProvider } from "@cuatoi/web-agent-core";
import { mcpToolProviders, sanitizeServerName, skipOutputValidation } from "@cuatoi/web-agent-mcp";
import { agentAllows } from "./brand-capabilities";
import type { BrandMcpServer } from "./brand-mcp.types";
import type { AgentBrand, BrandAgent, BrandMcpProviderOptions } from "./types";

/**
 * One tool provider per brand MCP server that the agent names in its `mcp`
 * key, in plugin.yml order. An agent with no `mcp` key gets [].
 *
 * Each provider's tools are filtered by the agent's choice for that server.
 * The choice names tools WITHOUT the `<sanitized server name>_` prefix that
 * `mapMcpToolToCustomToolDef` (@cuatoi/web-agent-mcp) adds, so the prefix is
 * stripped with the same sanitizer before the check.
 *
 * These providers must NOT go through the side panel's `filterProvider`: it
 * filters by the agent's `tools`, which lists built-in tool names only, so it
 * would drop every MCP tool.
 */
export function brandMcpProviders(
  brand: AgentBrand,
  agent: BrandAgent,
  options: BrandMcpProviderOptions = {},
): ToolProvider[] {
  const brandServers = brand.mcp ?? [];
  const brandNames = new Set(brandServers.map((s) => s.name));
  const servers: BrandMcpServer[] = [
    ...brandServers,
    ...(options.userServers ?? []).filter((s) => !brandNames.has(s.name)),
  ];
  return servers.flatMap((server) => {
    if (!Object.prototype.hasOwnProperty.call(agent.mcp, server.name)) return [];
    const { tools, excludeTools } = agent.mcp[server.name];
    const prefix = `${sanitizeServerName(server.name)}_`;
    const override = options.brandKeys?.[server.name]?.trim();
    const effectiveServer = override ? { ...server, apiKey: override } : server;
    return mcpToolProviders([effectiveServer], {
      // The extension page's CSP blocks AJV code generation, so tool
      // output schemas are not compiled.
      jsonSchemaValidator: skipOutputValidation,
      ...(options.connect ? { connect: options.connect } : {}),
    }).map((p): ToolProvider => ({
      ...p,
      load: async () =>
        (await p.load()).filter((t) =>
          agentAllows(
            tools,
            excludeTools,
            t.name.startsWith(prefix) ? t.name.slice(prefix.length) : t.name,
          )),
    }));
  });
}
