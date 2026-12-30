---
title: Configuration
---

# Configuration

You configure a session with one object, which you pass to
`createAgentSession()`. Every field is optional except `model`. The defaults come from `DEFAULT_CONFIG` (`src/config.ts`).

```ts
import { createAgentSession, DEFAULT_CONFIG } from "@cuatoi/web-agent-core";

const session = createAgentSession({
  baseURL: "/api/anthropic",
  model: "your-model-id",
  endpointType: "anthropic",
  maxRetries: 1,
  generation: { maxOutputTokens: 4000 },
  context: { ...DEFAULT_CONFIG.context, contextLength: 100_000 },
});
```

`SessionConfig` extends `AgentConfig` with session fields such as
`appContext`, `sources`, `scheduler` and `todo`. See [Session handling](./session-handling.md).

## `AgentConfig` fields

| Field | Type | Default | What it does |
|---|---|---|---|
| `baseURL` | `string` | `"/api/anthropic"` | The model endpoint the page calls. Point it at your own proxy, which adds the API key. See [Endpoint types](./providers.md#reverse-proxy-routes). |
| `model` | `string` | none | The model id sent to the endpoint. It is required: a session without `model` throws when it starts. |
| `fetch` | `typeof fetch` | the global `fetch` | A custom `fetch` for model requests, for example to add an auth header. |
| `maxIterations` | `number` | `200` | The most model steps in one turn. The turn ends when it reaches this number. |
| `queryResultMaxChars` | `number` | `6000` | The character budget of one `query_data` result. |
| `wideSourceFieldThreshold` | `number` | `40` | A source with more fields than this is wide: a row query against it must name its columns in `select`. The value is `DEFAULT_WIDE_SOURCE_FIELD_THRESHOLD`. |
| `context` | `ContextConfig` | see the next table | Context window and compaction settings. Pass a whole object, for example `{ ...DEFAULT_CONFIG.context, contextLength: 100_000 }`: a partial object replaces the default, and the fields you leave out become `undefined`. |
| `persist` | `boolean` | `false` | When `true`, sessions are saved to `sessionStore`, or to `IdbSessionStore` when `sessionStore` is not set. |
| `endpointType` | `"anthropic" \| "openai" \| "gemini" \| "mock" \| string` | `"anthropic"` | The wire format of the endpoint. Register a custom value with `providerRegistry`. See [Endpoint types](./providers.md). |
| `thinking` | `{ enabled: boolean; budgetTokens?: number }` | `{ enabled: false }` | Extended thinking. Only the `anthropic` endpoint reads it. `budgetTokens` is 1024 when you leave it out. |
| `generation` | `GenerationConfig` | `{ maxOutputTokens: 32000, maxRetries: 3 }` | Sampling and output settings. Your object is merged over the default. |
| `appendSystemPrompt` | `string` | none | Text added to the end of the built system prompt. |
| `blockGuidelines` | `string` | none | Accepted, but core does not add it to the prompt today. |
| `cues` | `CuesConfig` | `{ enabled: true, speed: "slow" }` | The agent cursor. See [Agent cursor](./action-cue.md). |
| `imageInput` | `boolean` | `true` | When `false`, image attachments are off, and the `see` tool and its prompt line are left out. |
| `models` | `ModelOption[]` | none | The models of the chat UI's model switcher. The transport ignores it. With fewer than two entries the switcher is hidden. |
| `tools` | `(ctx: ToolContext) => CustomToolDef[]` | `defaultTools` | Returns the full tool list for a turn. See [Composing tools, skills & renderers](./composition.md). |
| `skills` | `SkillDef[]` | `coreSkills()` | The skill list. See [Skills](./skill.md). |
| `skillRegistry` | `SkillRegistry` | none | An async skill source, read once at session start and merged over `skills`. On a name clash the registry entry wins. |
| `confirmInteraction` | `(detail: ConfirmInteractionDetail) => Promise<boolean>` | none | Asks the user before `create_skill` and `delete_skill` write. Return `true` to go on. Without it those tools do not ask. |
| `toolProviders` | `ToolProvider[]` | none | Async tool sources, loaded at session start. See [Tool providers](./tool-provider.md). |
| `attachmentProviders` | `AttachmentProvider[]` | none | Attachment sources for the chat composer, in order. See [Composer buttons](./attachment-providers.md). |
| `hooks` | `AgentHooks` | none | Lifecycle hooks. See [Lifecycle hooks](./hooks.md). |
| `requestTimeoutMs` | `number` | `900000` | The hard deadline of one request attempt, in milliseconds. |
| `maxRetries` | `number` | `5` | Transport retries for one request. Client errors 400, 401 and 403 and user aborts are never retried. The Anthropic provider makes one extra request without the rejected thinking blocks when a 400 names an invalid thinking signature; see [Rejected thinking blocks](./providers.md#rejected-thinking-blocks). |
| `onRetryAttempt` | `(attempt: number, maxRetries: number, error: unknown) => void` | set by core | `createAgentSession` replaces the value you pass. To see retries, use `session.subscribeEvents()` and the `auto-retry:attempt` event. |
| `onProviderFallback` | `(notice: ProviderFallbackNotice) => void` | set by core | `createAgentSession` replaces the value you pass. Use the `provider:fallback` event instead. |
| `sessionStore` | `SessionStore` | none | A custom session store, used when `persist` is `true`. Without it core uses `IdbSessionStore`. See [Session backend](./session-backend.md). |
| `sessionNamespace` | `string` | none | Gives the default `IdbSessionStore` its own IndexedDB database, `web-agent-<namespace>`. Ignored when `sessionStore` is set. |

## `ContextConfig` fields

| Field | Type | Default | What it does |
|---|---|---|---|
| `kTurnsVerbatim` | `number` | `3` | Compaction keeps this many of the most recent completed turns word for word. |
| `contextLength` | `number` | `180000` | The model's context window, in tokens. The usage meter and the compaction threshold use it. |
| `autoCompactPercent` | `number` | `0.75` | Compaction starts before a turn when the estimated use is above `contextLength` × `autoCompactPercent`. |
| `charsPerToken` | `number` | `4` | Characters per token, for the token estimate. |
| `jsonOverhead` | `number` | `1.15` | A multiplier on the token estimate for JSON structure. |
| `compactionMaxTokens` | `number` | `32000` | The output limit of the compaction summary call. |
| `mode` | `"assert" \| "warn"` | `"warn"` in a production build, otherwise `"assert"` | What a broken context rule does: `"assert"` throws, `"warn"` logs a warning. |

## `GenerationConfig` fields

| Field | Type | Default | What it does |
|---|---|---|---|
| `temperature` | `number` | none | Sampling temperature. Some models reject this field with HTTP 400. |
| `topP` | `number` | none | Nucleus sampling. |
| `topK` | `number` | none | Top-k sampling. The `openai` endpoint does not support it and reports a warning. |
| `maxOutputTokens` | `number` | `32000` | The output limit of one model call. |
| `stopSequences` | `string[]` | none | Text that ends the model's output. |
| `frequencyPenalty` | `number` | none | Accepted, but no built-in endpoint sends it today. |
| `presencePenalty` | `number` | none | Accepted, but no built-in endpoint sends it today. |
| `seed` | `number` | none | Sampling seed. The `openai` and `gemini` endpoints send it. |
| `maxRetries` | `number` | `3` | Accepted, but the built-in endpoints do not read it today. Use the top-level `maxRetries` to change retries. |
