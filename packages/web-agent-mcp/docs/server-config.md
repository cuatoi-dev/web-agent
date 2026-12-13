---
title: MCP server configuration
---

# MCP server configuration

## `McpServerConfig`

The first four fields are required (`src/types.ts:60-73`):

| Field | Type | Required | What it does |
|---|---|---|---|
| `name` | `string` | yes | Short id. Also the tool-name prefix after sanitizing. |
| `description` | `string` | yes | Reaches the model as one `# Tool guidelines` line. |
| `url` | `string` | yes | Streamable-HTTP MCP endpoint. Absolute, or relative to the page. |
| `required` | `boolean` | yes | `true` → load failure is a hard startup error. `false` → logged and skipped. |
| `apiKey` | `string` | no | Sent as `Authorization: Bearer <apiKey>`. Overrides any `Authorization` header and shared `options.apiKey`. |
| `headers` | `Record<string, string>` | no | Extra HTTP headers sent on every request. Merged over shared `options.headers`. |

**`required` has no default** — every server must state its degrade intent
explicitly rather than inherit one.

## Tool-name prefixing

`sanitizeServerName(name)` replaces every character outside `[a-zA-Z0-9_]`
with `_`, strips leading and trailing underscores, and falls back to `"mcp"`
for an empty result. The final tool name is `` `${prefix}_${mcpTool.name}` ``.
Worked rows, each covered by `src/client.test.ts:83-86`:

| `name` | prefix | a tool `place_order` becomes |
|---|---|---|
| `cat-store` | `cat_store` | `cat_store_place_order` |
| `my.server!v1` | `my_server_v1` | `my_server_v1_place_order` |
| `""` | `mcp` | `mcp_place_order` |

Sources: `src/client.ts:24-26, 70-71`;
`packages/web-agent-core/src/utils/sanitize-name.ts:5-7`.

## How `url` is resolved

`resolveMcpServerUrl(url, baseUrl?)` returns a string matching
`/^https?:\/\//i` unchanged. It resolves anything else with
`new URL(url, base)`, where `base` is `baseUrl`, else `window.location.href`,
else `"http://localhost"` when there is no `window`.
Source: `packages/web-agent-core/src/utils/resolve-url.ts:2-7`; test coverage
`src/client.test.ts:90-103`.

**Note:** `connectMcpClient` calls `resolveMcpServerUrl(serverUrl)` with
**no** base argument (`src/client.ts:134`), so in a browser the page URL is
always the base. A relative `url` like `"mcp"` resolves against wherever the
page is served, not against a fixed path.

## `ConnectMcpOptions`

Quoting `src/types.ts:13-24`:

| Option | Type | Default | Effect |
|---|---|---|---|
| `clientName` | `string` | `"web-agent-client"` | Client name sent in the MCP handshake. |
| `clientVersion` | `string` | `"0.1.0"` | Client version sent in the handshake. Not the package version. |
| `fetch` | `typeof fetch` | the global `fetch` | Passed to `StreamableHTTPClientTransport` for custom transport handling or test stubs. |
| `timeoutMs` | `number` | — | **Accepted by the type but not used.** `connectMcpClient` never reads it, so setting it has no effect. |
| `apiKey` | `string` | — | Sent as `Authorization: Bearer <apiKey>`. Replaces any `Authorization` entry in `headers`, ignoring letter casing. |
| `headers` | `Record<string, string>` | — | Extra HTTP headers attached to every request. |
| `jsonSchemaValidator` | `jsonSchemaValidator` | the SDK's AJV validator | Validates tool `outputSchema`. Pass `skipOutputValidation` in pages whose Content Security Policy blocks code generation from strings. |

Sources for the `timeoutMs` row: `src/types.ts:16` (declared), `src/client.ts:148-165`
(every place `options` is read).

## Passing options

`mcpToolProviders(servers, options?)` merges each server's `apiKey` and
`headers` over the shared `options`: a per-server value wins over a shared value
of the same name, and per-server headers merge over shared headers. It forwards
`clientName`, `clientVersion`, `fetch`, `timeoutMs` and `jsonSchemaValidator` to
every server unchanged. `options.connect` is a test seam that replaces the
network call. It defaults to `connectMcpClient`, and it lets tests supply a mock
without a real MCP server (`src/tool-providers.ts`).
