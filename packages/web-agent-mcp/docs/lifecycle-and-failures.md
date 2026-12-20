---
title: MCP lifecycle and failures
---

# MCP lifecycle and failures

## One provider per server — and why OpenAPI is different

`mcpToolProviders` returns `servers.map(…)` — one `ToolProvider` per server,
each carrying that server's `name` and `required`
(`src/tool-providers.ts`).

`openApiToolProviders` returns **one** provider for the whole source list
([tool-providers.ts](https://github.com/cuatoi-dev/web-agent/blob/main/packages/web-agent-openapi/src/tool-providers.ts)). The reason, from
that file's own comment: a tool name claimed by one source is refused to a
later source. Enforcing that rule needs a view across every source, and a
per-source provider cannot have that view. MCP has no cross-server naming rule
to enforce, because core handles collisions generically (see below). A
per-server provider is therefore the better fit: each one reports its own name
in errors and disposes only its own connection.

See core's [`ToolProvider`](https://github.com/cuatoi-dev/web-agent/blob/main/packages/web-agent-core/docs/tool-provider.md) seam
page for the interface itself, rather than repeating it here.

## Providers load once, at session start, concurrently

`loadToolProviders` runs `Promise.allSettled(providers.map((p) => p.load()))`
([tool-provider.ts](https://github.com/cuatoi-dev/web-agent/blob/main/packages/web-agent-core/src/tools/tool-provider.ts)).
`loadConfiguredToolProviders` calls it at session start
([controller.ts](https://github.com/cuatoi-dev/web-agent/blob/main/packages/web-agent-core/src/controller.ts)). When the providers
return at least one tool, core rebuilds the agent, so the first turn already
has the MCP tools and their `# Tool guidelines` line. The rebuild keeps the
conversation journal, so a `send()` that starts while the servers are still
connecting is not lost ([controller.ts](https://github.com/cuatoi-dev/web-agent/blob/main/packages/web-agent-core/src/controller.ts)).
If no provider returns a tool, core does not rebuild the agent.

## Assigning a new `toolProviders` list reloads it

`doUpdateConfig` compares the patch's `toolProviders` with the current array.
When it is a different array, core disposes every loaded provider — each MCP
client is closed — and loads the new list through
`loadConfiguredToolProviders()`, the same path session start uses
([controller.ts](https://github.com/cuatoi-dev/web-agent/blob/main/packages/web-agent-core/src/controller.ts)). The Lit `toolProviders` setter
queues that update ([chat-panel-props.ts](https://github.com/cuatoi-dev/web-agent/blob/main/packages/web-agent-lit/src/chat-ui/chat-panel-props.ts)),
so assigning `panel.toolProviders` after the session exists connects the new
servers. The conversation is kept. Assigning the same array again does
nothing.

## `required: false` — degrade

Core logs the failure with `console.warn`:

```
[tools] optional tool provider "<name>" failed to load — its tools are
unavailable this session: <message>
```

and the provider contributes no tools. The session starts normally
([tool-provider.ts](https://github.com/cuatoi-dev/web-agent/blob/main/packages/web-agent-core/src/tools/tool-provider.ts)).

## `required: true` — hard startup error

Core disposes every provider that already loaded, then throws a
`RequiredToolProviderError`:

```
Required tool provider(s) failed to load — "<name>": <message>
```

([tool-provider.ts](https://github.com/cuatoi-dev/web-agent/blob/main/packages/web-agent-core/src/tools/tool-provider.ts)). The
controller catches it, logs `[tools] tool provider startup failed:`, sets
`state.error`, notifies listeners, and re-throws so `session.initPromise`
rejects ([controller.ts](https://github.com/cuatoi-dev/web-agent/blob/main/packages/web-agent-core/src/controller.ts)).

## `dispose()`

`dispose()` closes the MCP client and clears the handle. It is a safe no-op
before `load()` (`src/tool-providers.ts`). Core calls it from the session's
`dispose()` for every provider that loaded. The session's `dispose()` does not
wait for these calls to finish
([controller.ts](https://github.com/cuatoi-dev/web-agent/blob/main/packages/web-agent-core/src/controller.ts)). Core also calls it for
every already-loaded provider when a required one fails
([tool-provider.ts](https://github.com/cuatoi-dev/web-agent/blob/main/packages/web-agent-core/src/tools/tool-provider.ts)).

## Tool-name collisions

Two servers whose prefixed names collide do not error. `buildTools` warns
`` Tool "<name>" is already defined — skipping duplicate. `` and keeps the
first ([build-tools.ts](https://github.com/cuatoi-dev/web-agent/blob/main/packages/web-agent-core/src/tools/build-tools.ts)). Give distinct `name`s to avoid it.

Core appends provider tools after the host's own tools
([controller-config.ts](https://github.com/cuatoi-dev/web-agent/blob/main/packages/web-agent-core/src/controller-config.ts)). So when
an MCP tool has the same name as a built-in or host tool, the built-in or host
tool stays and the MCP tool is skipped with the same warning.

## What a tool call returns

Only `text` content blocks survive. The package joins them with `\n` and trims
the result. A thrown error becomes `{ content: <message>, isError: true }`
rather than a rejection (`src/client.ts`).

## Bundling

This package reaches the MCP SDK through two dynamic `import()` calls with
**literal** specifiers and `webpackChunkName` comments (`src/client.ts`).
The literal specifier is required, because a variable one makes webpack emit
`Critical dependency: the request of a dependency is an expression` and drop
the module. Whether the SDK loads only on connect is the **host's** choice,
made in its webpack configuration:

- A host that sets `parser: { javascript: { dynamicImportMode: "eager" } }`
  inlines every dynamic import into the bundle that references it.
- A `splitChunks` cache group with a fixed `name` also moves the SDK out of its
  own chunk. A build with one `vendors` chunk that loads at page start has the
  MCP SDK in that chunk, with no separate `mcp-sdk-client` or
  `mcp-sdk-transport` file.
