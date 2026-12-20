---
title: Tool providers (async tool sources)
---

# Tool providers

`config.tools` is synchronous, so tools that must be discovered over a network
cannot come from it. `SessionConfig.toolProviders` is the async seam next to
it (`src/config.types.ts`, inherited from `AgentConfig`).

## The interface

From `src/tools/types.ts`:

```ts
interface ToolProvider {
  name: string;                                   // short id, used in log and error text
  label?: string;                                 // human name for messages, for example MCP server "crm"
  required: boolean;                              // true → a load failure is a hard startup error
  load(): Promise<CustomToolDef[]>;               // called at session start, and again for a new list passed to updateConfig()
  attachmentProviders?: AttachmentProvider[];     // merged once this provider has loaded
  hooks?: {
    onUserPrompt?: HookHandler<UserPromptPayload, UserPromptResult | void>;
    onPostTool?: HookHandler<PostToolPayload, PostToolResult | void>;
  };
  dispose?(): Promise<void> | void;               // called from the session's dispose()
}
```

A loaded provider's `onPostTool` handlers run before the host's, and later
handlers see an earlier handler's replaced outcome
(`src/controller-config.ts`). See
[the lifecycle hooks reference](./hooks.md) for the payload and result shapes.

Core exports the type and the loader from the package entry point
(`src/index.ts`): `loadToolProviders`, `RequiredToolProviderError`, and the
types `ToolProvider`, `ToolProviderFailure`, `LoadToolProvidersResult`.

## When `load()` runs

`loadConfiguredToolProviders()` (`src/controller.ts`) is awaited by
`initPromise` at session start. `updateConfig()` with a different
`toolProviders` array disposes every loaded provider (and the attachment
providers it registered), then loads the new list through the same function.
The same array loads nothing again. A load that a newer `updateConfig()`
replaced while it ran is dropped, and its providers are disposed. The
conversation is kept in every case.

`send()` waits for this load and for any reload that `updateConfig()` starts,
so a message sent in the same tick as `createAgentSession()` runs its first
turn with the provider tools, and a `send()` right after `updateConfig()` runs
with the reloaded tools. A `required: true` provider that fails at start-up
makes every `send()` reject with the `initPromise` error object and add no
message, until a later `updateConfig()` reload succeeds.

## The `required` degrade rule

From `src/tools/tool-provider.ts`: a `required: false` provider that fails is
`console.warn`-logged and contributes no tools; the session continues. The
session also records it in `state.toolSourceFailures` as
`{ name, label, message }`. The list is replaced on every provider load and is
`[]` when every provider loaded. The Lit chat panel shows one dismissible
notice per entry, above the message list.
A `required: true` provider that fails disposes every provider that already
loaded and throws `RequiredToolProviderError`; the session's `initPromise`
rejects and `state.error` is set (`src/controller.ts`).

## Providers load concurrently, and their tools come last

`loadToolProviders()` starts every `load()` in the same tick
(`src/tools/tool-provider.ts`), so a slow provider never serializes a fast one.
`src/controller-config.ts` appends provider tools **after** whatever
`config.tools` produced, and `buildTools` keeps the first tool of a duplicate
name — so a built-in of the same name wins.

## `toolProviders` versus `config.tools`

| | `config.tools` (`src/config.types.ts`) | `toolProviders` (`src/config.types.ts`) |
|---|---|---|
| Shape | sync factory `(ctx) => CustomToolDef[]` | `ToolProvider[]` with async `load()` |
| Use when | the host already holds the tools | the tools must be discovered (MCP, OpenAPI, DOM) |

## `dispose()`

Called from the session's `dispose()` (`src/controller.ts`), via
`Promise.allSettled` over the providers that loaded.

## Who implements this

`@cuatoi/web-agent-mcp` (`mcpToolProviders`), `@cuatoi/web-agent-openapi`
(`openApiToolProviders`), `@cuatoi/web-agent-dom` (`domTools`).
