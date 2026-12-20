# @cuatoi/web-agent-mcp

Remote MCP (Model Context Protocol) client tools for the web-agent in-app browser
agent. It connects to Streamable-HTTP MCP servers and exposes their tools to the
agent through `@cuatoi/web-agent-core`'s `ToolProvider` seam.

## Install

```bash
npm install @cuatoi/web-agent-core @cuatoi/web-agent-mcp
# or
pnpm add @cuatoi/web-agent-core @cuatoi/web-agent-mcp
```

## Usage

```ts
import { createAgentSession } from "@cuatoi/web-agent-core";
import { mcpToolProviders } from "@cuatoi/web-agent-mcp";

const session = createAgentSession({
  // …the rest of your SessionConfig…
  toolProviders: mcpToolProviders([
    {
      name: "orders",
      description: "Order tools from the store's MCP endpoint",
      url: "/mcp",          // relative — resolved against the page, so same-origin
      required: true,       // no default: every server states its own intent
    },
  ]),
});

await session.initPromise;  // rejects if a required server fails to load
```

`mcpToolProviders` returns **one provider per server**. Providers load at
session start, and again when a new `toolProviders` list is assigned. All of
them load concurrently. A `required: true` server that
fails to connect is a hard startup error. A `required: false` server that fails
is logged and skipped.

## Options

You can pass authentication and request headers on each server entry in
`McpServerConfig`, or as shared defaults in the second argument to
`mcpToolProviders(servers, options)` (or directly to `connectMcpClient`):

- `apiKey` — Sent on every request as `Authorization: Bearer <apiKey>`. If
  `headers` also contains an `Authorization` entry (any letter casing),
  `apiKey` replaces it.
- `headers` — Extra HTTP headers attached to every request. In
  `mcpToolProviders`, per-server headers merge over shared `options.headers`,
  and a per-server `apiKey` overrides `options.apiKey`.
- `jsonSchemaValidator` — Custom JSON Schema validator passed to the MCP SDK
  `Client` for tool `outputSchema` validation. When omitted, the SDK uses its
  default AJV validator. In pages whose Content Security Policy (CSP) blocks
  code generation from strings (such as browser extensions), pass
  `skipOutputValidation` to accept tool outputs without compiling schemas:

```ts
import { mcpToolProviders, skipOutputValidation } from "@cuatoi/web-agent-mcp";

const providers = mcpToolProviders(
  [
    {
      name: "orders",
      description: "Order tools",
      url: "https://mcp.example.com/mcp",
      required: true,
      apiKey: token,
      headers: { "X-Tenant": "acme" },
    },
  ],
  { jsonSchemaValidator: skipOutputValidation },
);
```

## Documentation

See [`docs/README.md`](./docs/README.md) — getting started, server configuration,
lifecycle and failures, and the full API reference.

## License

Apache-2.0 — see [LICENSE](./LICENSE).
