# @cuatoi/web-agent-openapi

Declarative OpenAPI API-call tools for the web-agent in-app browser agent — reads an
OpenAPI 3.x document, turns a whitelist of operations into agent tools, and runs the
requests.

## Install

```bash
npm install @cuatoi/web-agent-core @cuatoi/web-agent-openapi
# or
pnpm add @cuatoi/web-agent-core @cuatoi/web-agent-openapi
```

## Usage

```ts
import { createAgentSession } from "@cuatoi/web-agent-core";
import { openApiToolProviders } from "@cuatoi/web-agent-openapi";

const session = createAgentSession({
  baseURL: "/api/anthropic",
  model: "your-model-id",
  endpointType: "anthropic",
  toolProviders: openApiToolProviders([
    {
      name: "cat-store",
      description: "Cat Store REST API",
      specUrl: "/cat-store/openapi.json",
      operations: ["listCats", "getCat"],
      credentials: "same-origin",   // required: no default
      required: true,               // true → hard startup error on failure
    },
  ]),
});

await session.initPromise;  // rejects if a required source fails to load
```

The whole source list becomes **one** `ToolProvider`. A tool name claimed by one
source is refused to a later source — a rule that needs a view across all sources. A
source with `required: true` that fails to load is a hard startup error. A
`required: false` source that fails is logged and skipped, and the rest still load.

`$ref` resolution is done by a module inside this package, so the only runtime
dependency is `@cuatoi/web-agent-core`. The resolver follows a `$ref` only
when it starts with `#`; it has no network or file access at all, so an external
`$ref` is never fetched — see [Airgap and bundling](./docs/airgap.md).

## Limitations

- The document's `servers` list is ignored. Each request path is resolved
  against the URL of the document itself (`specUrl`).
- Only `path` and `query` parameters are supported. An operation with a
  `header` or `cookie` parameter makes its source fail to load.
- Only JSON request bodies are supported. An operation whose request body has
  no `application/json` media type makes its source fail to load.
- The package does no authentication. It ignores `securitySchemes` and
  `security` in the document. To add a header to each request, use the
  source's `fetch` hook. See [Source configuration](./docs/source-config.md).

## Documentation

See [`docs/README.md`](./docs/README.md) — getting started, source configuration,
operations and responses, lifecycle and failures, airgap and bundling, and the full
API reference.

## License

Apache-2.0 — see [LICENSE](./LICENSE).
