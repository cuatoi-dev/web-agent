---
title: MCP API reference
---

# MCP API reference

This page lists every export in `src/index.ts:1-19` — six functions, one
constant and six types.

## Functions

| Export | Signature | Source |
|---|---|---|
| `mcpToolProviders` | `(servers: McpServerConfig[], options?: ConnectMcpOptions & { connect?: typeof connectMcpClient }) => ToolProvider[]` | `src/tool-providers.ts:42-48` |
| `connectMcpClient` | `(serverName: string, serverUrl: string, options?: ConnectMcpOptions) => Promise<McpClientSession>` | `src/client.ts:129-133` |
| `mapMcpToolToCustomToolDef` | `(serverName: string, mcpTool: McpToolInfo, callToolFn: (args: Record<string, unknown>) => Promise<McpCallToolResult>) => CustomToolDef` | `src/client.ts:65-69` |
| `resolveMcpServerUrl` | `(url: string, baseUrl?: string) => string` | `src/client.ts:29-31` |
| `formatMcpContent` | `(content: McpContentBlock[] \| undefined) => { text: string; images: ToolImage[] }` | `src/client.ts:34-61` |
| `sanitizeServerName` | `(name: string) => string` | `src/client.ts:24-26` |

`mcpToolProviders` builds one `ToolProvider` per server. See
[Getting started](./getting-started.md) for wiring and
[Lifecycle and failures](./lifecycle-and-failures.md) for the `required`
degrade rule.

`connectMcpClient` opens the Streamable-HTTP connection and returns an
`McpClientSession`. You call it directly only for a custom `connect` test seam.
Normal hosts call it through `mcpToolProviders`.

`mapMcpToolToCustomToolDef` wraps one MCP tool as a `CustomToolDef`. It prefixes
the name with the sanitized server name, and its `execute` catches a thrown
error into `{ content, isError: true }` (`src/client.ts:78-92`).

`resolveMcpServerUrl` and `sanitizeServerName` are the two small pure helpers
that `connectMcpClient` and `mapMcpToolToCustomToolDef` build on. See
[Server configuration](./server-config.md) for their exact rules.

`formatMcpContent` extracts `text` blocks into a single trimmed string and
converts valid `image` blocks into `ToolImage` items (`{ dataUrl, mediaType }`).
It drops invalid images and other block types (resource, audio) silently
(`src/client.ts:34-61`).

## Constants

| Export | Type | Source |
|---|---|---|
| `skipOutputValidation` | `jsonSchemaValidator` | `src/client.ts:102-109` |

`skipOutputValidation` is a no-op JSON Schema validator. Pass it as
`jsonSchemaValidator` in pages whose Content Security Policy blocks code
generation from strings (such as browser extensions). It accepts every tool
output unchanged, so the MCP SDK does not compile an AJV validator for a tool's
`outputSchema`.

## Types

Every type is declared in `src/types.ts`. `src/client.ts:15-21` and
`src/tool-providers.ts:9` re-export them, and `src/index.ts:2, 13-19`
re-exports them from those two files. You import every type from
`@cuatoi/web-agent-mcp`.

### `McpServerConfig` — `src/types.ts:60-73`

| Field | Type |
|---|---|
| `name` | `string` |
| `description` | `string` |
| `url` | `string` |
| `required` | `boolean` |
| `apiKey` | `string \| undefined` |
| `headers` | `Record<string, string> \| undefined` |

The first four fields are required — see [Server configuration](./server-config.md).

### `McpClientSession` — `src/types.ts:4-11`

| Field | Type |
|---|---|
| `serverName` | `string` |
| `serverUrl` | `string` |
| `tools` | `CustomToolDef[]` |
| `client` | `unknown` |
| `transport` | `unknown` |
| `close` | `() => Promise<void>` |

`client` and `transport` are typed `unknown` on purpose — the session keeps them
opaque. `ConnectMcpOptions.jsonSchemaValidator` uses the SDK's
`jsonSchemaValidator` interface. `close()` is the supported handle for tearing
the connection down.

### `ConnectMcpOptions` — `src/types.ts:13-24`

| Field | Type |
|---|---|
| `clientName` | `string \| undefined` |
| `clientVersion` | `string \| undefined` |
| `timeoutMs` | `number \| undefined` |
| `fetch` | `typeof fetch \| undefined` |
| `apiKey` | `string \| undefined` |
| `headers` | `Record<string, string> \| undefined` |
| `jsonSchemaValidator` | `jsonSchemaValidator \| undefined` |

`timeoutMs` is accepted but never read — see
[Server configuration](./server-config.md).

### `McpToolInfo` — `src/types.ts:26-30`

| Field | Type |
|---|---|
| `name` | `string` |
| `description` | `string \| undefined` |
| `inputSchema` | `Record<string, unknown> \| undefined` |

A missing `description` falls back to `` `MCP tool ${name} from ${serverName}` ``;
a missing `inputSchema` falls back to `{ type: "object", properties: {} }`
(`src/client.ts:72, 76`).

### `McpContentBlock` — `src/types.ts:32-38`

| Field | Type |
|---|---|
| `type` | `string` |
| `text` | `string \| undefined` |
| `data` | `string \| undefined` |
| `mimeType` | `string \| undefined` |
| `[key: string]` | `unknown` |

### `McpCallToolResult` — `src/types.ts:40-44`

| Field | Type |
|---|---|
| `content` | `McpContentBlock[] \| undefined` |
| `isError` | `boolean \| undefined` |
| `[key: string]` | `unknown` |

## SDK version

The pinned SDK is `@modelcontextprotocol/sdk` **1.27.0** (`package.json:40`),
which advertises MCP protocol revision **2025-11-25**.
