---
title: Core API reference
---

# Core API reference

This page lists every export of `@cuatoi/web-agent-core`. Import from the package root unless the row says `./date-time`:

```ts
import { createAgentSession } from "@cuatoi/web-agent-core";
import { dateTimeCalcTool } from "@cuatoi/web-agent-core/date-time";
```

For the session options, see [Configuration](./configuration.md).

## Session

| Export | Kind | Signature | What it does |
|---|---|---|---|
| `buildSystemPrompt` | function | `buildSystemPrompt(app: AppContext, opts?: { blockGuidelines?: string; imageInput?: boolean; toolSnippets?: string[]; skills?: SkillDef[]; toolNames?: string[]; }): string` | Builds the full system prompt string from the app context and options. |
| `CompactionError` | class | `class CompactionError` | Error thrown when context compaction fails or hits a context invariant. See [Compaction](./compaction.md). |
| `ContextManager` | class | `class ContextManager` | Manages conversation turns, token estimates, and compaction state. See [Compaction](./compaction.md). |
| `createAgentSession` | function | `createAgentSession(config: SessionConfig): AgentSession` | Creates a chat session controller with state subscription, persistence, and tool loading. See [Session handling](./session-handling.md). |
| `createPageAgent` | function | `createPageAgent(cfg: AgentConfig, ctx: ToolContext, cm: ContextManager): { _client: { messages: { create(params: Record<string, unknown>, opts?: { signal?: AbortSignal; }): unknown; }; }; _model: LanguageModel; readonly modelId: string; setModel(id: string): void; buildCallOptions: (messages: ModelMessage[], overrides?: { maxOutputTokens?: number; abortSignal?: AbortSignal; }) => ProviderCallOptions; customToolDefs: CustomToolDef[]; callModel(opts: ProviderCallOptions): Promise<ProviderResult>; generate(opts: { messages: ModelMessage[]; abortSignal: AbortSignal; onStep?: () => void; }): Promise<{ text: string; response: { messages: ModelMessage[]; }; steps: { finishReason: "tool-calls" \| "stop"; usage: { inputTokens: number; outputTokens: number; cacheReadTokens?: number; cacheCreationTokens?: number; }; }[]; }>; }` | Builds the low-level agent object that runs model calls and tool steps for a session. |
| `defaultBaseURLFor` | function | `defaultBaseURLFor(type: "anthropic" \| "openai" \| "gemini"): string` | Returns the default proxy base URL for a built-in endpoint type. See [Endpoint types](./providers.md). |
| `DEFAULT_CONFIG` | constant | | Default values for `AgentConfig` fields used by `createAgentSession`. See [Configuration](./configuration.md). |
| `DEFAULT_WIDE_SOURCE_FIELD_THRESHOLD` | constant | | Default field count threshold above which a data source requires explicit `select` columns. |
| `runCompaction` | function | `runCompaction(cm: ContextManager, agent: { _client: { messages: { create(params: Record<string, unknown>, opts?: { signal?: AbortSignal; }): unknown; }; }; _model: LanguageModel; readonly modelId: string; setModel(id: string): void; buildCallOptions: (messages: ModelMessage[], overrides?: { maxOutputTokens?: number; abortSignal?: AbortSignal; }) => ProviderCallOptions; customToolDefs: CustomToolDef[]; callModel(opts: ProviderCallOptions): Promise<ProviderResult>; generate(opts: { messages: ModelMessage[]; abortSignal: AbortSignal; onStep?: () => void; }): Promise<{ text: string; response: { messages: ModelMessage[]; }; steps: { finishReason: "tool-calls" \| "stop"; usage: { inputTokens: number; outputTokens: number; cacheReadTokens?: number; cacheCreationTokens?: number; }; }[]; }>; }, cfg: AgentConfig, opts?: { summarize?: SummarizeFn; timeoutMs?: number; observer?: CompactionObserver; }): Promise<CompactionResult>` | Compacts older conversation turns into a summary to free context space. See [Compaction](./compaction.md). |
| `runHooks` | function | `runHooks<E extends HookEvent>(hooks: AgentHooks, event: E, payload: HookPayloads[E]): Promise<HookResults[E]>` | Runs all registered lifecycle hook handlers for an event. See [Lifecycle hooks](./hooks.md). |
| `SPEED_PRESETS` | constant | | Maps cursor speed preset names to timing values. See [Agent cursor](./action-cue.md). |
| `summariseInCachedConversation` | function | `summariseInCachedConversation(cm: ContextManager, agent: { _client: { messages: { create(params: Record<string, unknown>, opts?: { signal?: AbortSignal; }): unknown; }; }; _model: LanguageModel; readonly modelId: string; setModel(id: string): void; buildCallOptions: (messages: ModelMessage[], overrides?: { maxOutputTokens?: number; abortSignal?: AbortSignal; }) => ProviderCallOptions; customToolDefs: CustomToolDef[]; callModel(opts: ProviderCallOptions): Promise<ProviderResult>; generate(opts: { messages: ModelMessage[]; abortSignal: AbortSignal; onStep?: () => void; }): Promise<{ text: string; response: { messages: ModelMessage[]; }; steps: { finishReason: "tool-calls" \| "stop"; usage: { inputTokens: number; outputTokens: number; cacheReadTokens?: number; cacheCreationTokens?: number; }; }[]; }>; }, cfg: AgentConfig, opts?: { signal?: AbortSignal; }): Promise<string>` | Generates a compaction summary by appending a summary turn to the cached conversation. See [Compaction](./compaction.md). |
| `toHookArray` | function | `toHookArray(entry: unknown): ((p: unknown) => unknown)[]` | Normalizes a single hook handler or handler array into an array. See [Lifecycle hooks](./hooks.md). |

## Tools

| Export | Kind | Signature | What it does |
|---|---|---|---|
| `assertImagePayload` | function | `assertImagePayload(dataUrlOrBase64: string): void` | Throws if a data URL or base64 string has no usable image payload. See [Image support](./image-support.md). |
| `buildTools` | function | `buildTools(ctx: ToolContext, defs: CustomToolDef[]): { tools: Tool[]; executors: Record<string, ToolExecutor>; }` | Converts custom tool definitions into runtime tool schemas and executor functions. See [Custom tools](./custom-tool.md). |
| `calcInputSchema` | constant | | Input schema for the `calc` tool. See [Tools](./tools.md). |
| `calcTool` | constant | | Built-in opt-in calculator tool definition for evaluating math expressions. See [Tools](./tools.md). |
| `compactionTools` | function | `compactionTools(): CustomToolDef[]` | Returns the tools that let the agent request context compaction. See [Compaction](./compaction.md). |
| `createScheduler` | function | `createScheduler(deps: SchedulerDependencies): SchedulerRegistry` | Creates a scheduler registry for recurring and delayed agent tasks. See [Scheduler](./scheduler.md). |
| `createTodoStore` | function | `createTodoStore(options?: CreateTodoStoreOptions): TodoStore` | Creates a store that tracks the agent's task list within a session. See [Todo tracking](./todo.md). |
| `dataTools` | function | `dataTools(): CustomToolDef[]` | Returns the built-in data source inspection and query tools. See [Tools](./tools.md). |
| `defaultTools` | function | `defaultTools(ctx: ToolContext): CustomToolDef[]` | Returns the default set of tools wired into a session. See [Composing tools, skills & renderers](./composition.md). |
| `downscaleToolImage` | function | `downscaleToolImage(dataUrl: string): Promise<string>` | Downscales a tool-produced image data URL to fit `TOOL_IMAGE_LIMITS`. See [Image support](./image-support.md). |
| `formatHumanDuration` | function | `formatHumanDuration(ms: number): string` | Formats a duration in milliseconds as a short human-readable string. See [Scheduler](./scheduler.md). |
| `formatHumanEvery` | function | `formatHumanEvery(spec: unknown): string` | Formats a schedule cadence specification as readable text. See [Scheduler](./scheduler.md). |
| `formatMs` | function | `formatMs(ms: number): string` | Formats a millisecond count as a compact unit string. See [Scheduler](./scheduler.md). |
| `genuiTools` | function | `genuiTools(): CustomToolDef[]` | Returns the generative UI tools for rendering structured blocks. See [Generative UI](./generative-ui.md). |
| `GET_FIELD_DETAILS_DEF` | constant | | Tool definition for `get_field_details`. See [Tools](./tools.md). |
| `loadToolProviders` | function | `loadToolProviders(providers: ToolProvider[]): Promise<LoadToolProvidersResult>` | Loads all configured tool providers and collects their tools, hooks, and failures. See [Tool providers](./tool-provider.md). |
| `MAX_CALC_EXPRESSION_LENGTH` | constant | | Maximum allowed character length for a `calc` expression. |
| `MAX_CALC_OUTPUT_LENGTH` | constant | | Maximum allowed character length for formatted `calc` output. |
| `MAX_CALC_TIMEOUT_MS` | constant | | Maximum execution timeout in milliseconds for a `calc` evaluation. |
| `parseEvery` | function | `parseEvery(spec: unknown): { ms: number; } \| { error: string; }` | Parses a schedule interval specification into milliseconds or an error message. See [Scheduler](./scheduler.md). |
| `RequiredToolProviderError` | class | `class RequiredToolProviderError` | Error thrown when one or more required tool providers fail to load. See [Tool providers](./tool-provider.md). |
| `runCalc` | function | `runCalc(input: Record<string, unknown>, ctx: ToolContext): ToolOutcome` | Executes the `calc` tool logic directly against an input object. See [Tools](./tools.md). |
| `runQueryData` | function | `runQueryData(input: Record<string, unknown>, ctx: ToolContext): Promise<ToolOutcome>` | Executes the `query_data` tool against the session's data sources. See [Tools](./tools.md). |
| `SAMPLE_FIELD_VALUES_DEF` | constant | | Tool definition for `sample_field_values`. See [Tools](./tools.md). |
| `sampleGreetingTool` | constant | | Sample custom tool definition that returns a greeting. |
| `sampleQuickReplyTool` | constant | | Sample custom tool definition that emits quick-reply buttons. |
| `schedulerTools` | function | `schedulerTools(ctx?: ToolContext): CustomToolDef[]` | Returns the tools for creating, listing, and deleting scheduled tasks. See [Scheduler](./scheduler.md). |
| `selectRequiredForWideSource` | function | `selectRequiredForWideSource(source: string, columnCount: number, threshold: number, exampleFields: string[]): string` | Formats the error message telling the model to supply `select` columns for a wide source. |
| `skillTools` | function | `skillTools(ctx?: ToolContext): CustomToolDef[]` | Returns the built-in skill search, load, create, and delete tools. See [Skills](./skill.md). |
| `timeTools` | function | `timeTools(): CustomToolDef[]` | Returns the built-in `get_time` tool. See [Tools](./tools.md). |
| `todoTools` | function | `todoTools(ctx?: ToolContext): CustomToolDef[]` | Returns the `todo_write` and `todo_read` tools. See [Todo tracking](./todo.md). |
| `TOOL_DEFS` | constant | | Map of built-in core tool definitions. See [Tools](./tools.md). |
| `TOOL_IMAGE_LIMITS` | constant | | Default pixel and byte limits applied by `downscaleToolImage`. See [Image support](./image-support.md). |
| `waitTools` | function | `waitTools(): CustomToolDef[]` | Returns the built-in `wait` tool. See [Tools](./tools.md). |
| `dateTimeCalcInputSchema` (`./date-time`) | constant | | Input schema for the `date_time_calc` tool. See [Tools](./tools.md). |
| `dateTimeCalcTool` (`./date-time`) | constant | | Opt-in date and time calculation tool exported from `./date-time`. See [Tools](./tools.md). |
| `runDateTimeCalc` (`./date-time`) | function | `runDateTimeCalc(input: Record<string, unknown>, ctx: ToolContext, clock?: DateTimeCalcClock): ToolOutcome` | Executes the `date_time_calc` tool logic directly with an optional clock override. See [Tools](./tools.md). |

## Skills

| Export | Kind | Signature | What it does |
|---|---|---|---|
| `calculationSkill` | constant | | Opt-in skill that teaches the agent when and how to use `calc`. See [Tools](./tools.md). |
| `coreSkills` | function | `coreSkills(): SkillDef[]` | Returns the default list of skills included in a session. See [Skills](./skill.md). |
| `LocalStorageSkillRegistry` | class | `class LocalStorageSkillRegistry` | Browser `localStorage`-backed implementation of `SkillRegistry`. See [Skills](./skill.md). |
| `schedulerSkills` | function | `schedulerSkills(): SkillDef[]` | Returns the built-in skills for working with scheduled tasks. See [Scheduler](./scheduler.md). |
| `dateTimeCalculationSkill` (`./date-time`) | constant | | Opt-in skill paired with `dateTimeCalcTool` from `./date-time`. See [Tools](./tools.md). |

## Providers and transports

| Export | Kind | Signature | What it does |
|---|---|---|---|
| `createAnthropicLanguageModel` | function | `createAnthropicLanguageModel(cfg: AgentConfig, opts?: { fetch?: (input: RequestInfo \| URL, init?: RequestInit) => Promise<Response>; }): AnthropicLanguageModel` | Creates a language model adapter for the Anthropic Messages API format. See [Endpoint types](./providers.md). |
| `createFallbackProviderFactory` | function | `createFallbackProviderFactory(entries: FallbackChainEntry[]): ProviderFactory` | Wraps an ordered list of fallback provider entries into a single `ProviderFactory`. See [Endpoint types](./providers.md). |
| `createGeminiLanguageModel` | function | `createGeminiLanguageModel(cfg: AgentConfig, opts?: { fetch?: (input: RequestInfo \| URL, init?: RequestInit) => Promise<Response>; }): GeminiLanguageModel` | Creates a language model adapter for the Gemini API format. See [Endpoint types](./providers.md). |
| `createOpenAILanguageModel` | function | `createOpenAILanguageModel(cfg: AgentConfig, opts?: { fetch?: (input: RequestInfo \| URL, init?: RequestInit) => Promise<Response>; }): OpenAILanguageModel` | Creates a language model adapter for the OpenAI Chat Completions API format. See [Endpoint types](./providers.md). |
| `imageReachesModel` | function | `imageReachesModel(imageInputEnabled?: boolean, supportsVision?: boolean): boolean` | Returns whether image parts should be sent to the model based on config and vision support. See [Image support](./image-support.md). |
| `modelSupportsVision` | function | `modelSupportsVision(endpointType: string, model: string): boolean` | Reports whether a given endpoint type and model id accept image inputs. See [Image support](./image-support.md). |
| `providerRegistry` | constant | | Registry that maps `endpointType` names to `ProviderFactory` functions. See [Endpoint types](./providers.md). |
| `withRetry` | function | `withRetry(cfg: AgentConfig): LanguageModelMiddleware` | Creates middleware that retries retryable transport errors up to `cfg.maxRetries`. See [Endpoint types](./providers.md). |
| `wrapProvider` | function | `wrapProvider(model: LanguageModel, middleware: LanguageModelMiddleware \| LanguageModelMiddleware[]): LanguageModel` | Wraps a `LanguageModel` with one or more middleware layers. See [Endpoint types](./providers.md). |

## Storage

| Export | Kind | Signature | What it does |
|---|---|---|---|
| `IdbSessionStore` | class | `class IdbSessionStore` | Default IndexedDB-backed `SessionStore` used when `persist` is `true`. See [Session backend](./session-backend.md). |

## Data sources

| Export | Kind | Signature | What it does |
|---|---|---|---|
| `runQuery` | function | `runQuery(rows: Record<string, unknown>[], schema: FieldSchema[], q: DataQuery): QueryResult` | Executes a structured `DataQuery` against an in-memory array of rows. |
| `serializeResult` | function | `serializeResult(result: QueryResult, maxChars?: number): string` | Serializes a `QueryResult` to a character-bounded string for tool output. |

## Attachments

| Export | Kind | Signature | What it does |
|---|---|---|---|
| `ATTACHMENT_CHIPS_KEY` | constant | | Metadata key under which attachment chips are stored on a session message. |
| `HIDDEN_PROMPT_TEXT_KEY` | constant | | Metadata key under which an `onUserPrompt` handler lists text parts added only for the model. |
| `imageAttachmentProvider` | function | `imageAttachmentProvider(opts?: ImageAttachmentProviderOptions): AttachmentProvider` | Creates the built-in image attachment provider for the chat composer. See [Image support](./image-support.md). |

## UI blocks

| Export | Kind | Signature | What it does |
|---|---|---|---|
| `ButtonsBlockSchema` | constant | | Zod schema for validating a buttons UI block. See [Generative UI](./generative-ui.md). |
| `FormBlockSchema` | constant | | Zod schema for validating a form UI block. See [Generative UI](./generative-ui.md). |
| `FORM_FIELD_DEFS` | constant | | Definitions for the supported form field kinds. See [Generative UI](./generative-ui.md). |
| `FormFieldSchema` | constant | | Zod schema for validating an individual form field. See [Generative UI](./generative-ui.md). |
| `formSubmitToMessage` | function | `formSubmitToMessage(id: string, values: Record<string, unknown>): string` | Formats a submitted form payload into a user message string. See [Generative UI](./generative-ui.md). |
| `PluginBlockSchema` | constant | | Zod schema for validating a plugin UI block. See [Generative UI](./generative-ui.md). |
| `RenderableBlockSchema` | constant | | Zod schema for validating any renderable block. See [Generative UI](./generative-ui.md). |
| `UIBlockSchema` | constant | | Zod schema for validating any structured UI block. See [Generative UI](./generative-ui.md). |
| `validateRenderableBlock` | function | `validateRenderableBlock(raw: unknown): Promise<{ ok: true; value: RenderableBlock; } \| { ok: false; message: string; }>` | Validates a raw value as a `RenderableBlock` and returns a typed result or error message. See [Generative UI](./generative-ui.md). |
| `validateUIBlock` | function | `validateUIBlock(raw: unknown): Promise<{ ok: true; value: UIBlock; } \| { ok: false; message: string; }>` | Validates a raw value as a `UIBlock` and returns a typed result or error message. See [Generative UI](./generative-ui.md). |

## Testing (mock provider)

Set `endpointType: "mock"` to run a session against a script instead of a model.

| Export | Kind | Signature | What it does |
|---|---|---|---|
| `createMockProvider` | function | `createMockProvider(script: MockScript, opts?: { provider?: string; modelId?: string; }): LanguageModel` | Creates a `LanguageModel` that replays a `MockScript` without network calls. |
| `ECHO_SCRIPT` | constant | | Built-in `MockScript` that echoes the last user message back. |
| `setMockScript` | function | `setMockScript(s: MockScript): void` | Replaces the script used by the registered `"mock"` endpoint provider. |

## Types

| Export | Kind | Signature | What it does |
|---|---|---|---|
| `AgentConfig` | type | | Configuration object passed to `createAgentSession`. See [Configuration](./configuration.md). |
| `AgentHooks` | type | | Map of lifecycle hook events to handler functions. See [Lifecycle hooks](./hooks.md). |
| `AgentSession` | type | | Public handle returned by `createAgentSession`. See [Session handling](./session-handling.md). |
| `Aggregation` | type | | Aggregation specification inside a `DataQuery`. |
| `AppContext` | type | | Host application metadata included in the system prompt. |
| `AttachmentProvider` | type | | Interface for a composer attachment source. |
| `AttachmentProviderView` | type | | Read-only view of an attachment provider exposed to UI code. |
| `AuditEntry` | type | | Audit record written by `ContextManager` for context changes. |
| `ButtonsBlock` | type | | Data shape for a quick-reply buttons UI block. See [Generative UI](./generative-ui.md). |
| `CompactionObserver` | type | | Callback interface notified during compaction phases. See [Compaction](./compaction.md). |
| `CompactionOutcome` | type | | Summary outcome status of a compaction run. See [Compaction](./compaction.md). |
| `CompactionRequestOutcome` | type | | Outcome returned when the agent requests compaction via tool call. |
| `CompactionResult` | type | | Full result returned by `runCompaction`. See [Compaction](./compaction.md). |
| `CompactionRowStatus` | type | | Status value for a compaction row in session messages. |
| `CompactionStats` | type | | Token and turn counts captured during compaction. See [Compaction](./compaction.md). |
| `ComposerApi` | type | | The composer operations (`insertText`, `getText`, `appendText`, `replaceEnd`, `submit`) a provider receives through `attachComposer`. |
| `ConfirmInteractionDetail` | type | | Payload passed to `AgentConfig.confirmInteraction`. See [Configuration](./configuration.md). |
| `ContextConfig` | type | | Context window and compaction threshold options. See [Configuration](./configuration.md). |
| `ContextRange` | type | | A range, such as a volume slider, that an attachment provider's `contextRange()` returns for the button's context menu. See [Attachment providers](./attachment-providers.md). |
| `CueKind` | type | | Kind identifier for an agent cursor cue. See [Agent cursor](./action-cue.md). |
| `CuesConfig` | type | | Configuration for the agent cursor. See [Agent cursor](./action-cue.md). |
| `CustomToolDef` | type | | Definition of a host-provided or built-in tool. See [Custom tools](./custom-tool.md). |
| `DataQuery` | type | | Structured query object executed by `runQuery`. |
| `DataSourceProvider` | type | | Provider interface that exposes schemas and rows for data tools. |
| `ErrorCardBlock` | type | | Data shape for an error card UI block. See [Generative UI](./generative-ui.md). |
| `FallbackChainEntry` | type | | Single endpoint entry in `createFallbackProviderFactory`. See [Endpoint types](./providers.md). |
| `FieldAllowEntry` | type | | Allowlist entry controlling access to a data source field. |
| `FieldDetailsQuery` | type | | Input query shape for `get_field_details`. |
| `FieldDetailsResult` | type | | Result shape returned by `get_field_details`. |
| `FieldSampleQuery` | type | | Input query shape for `sample_field_values`. |
| `FieldSampleResult` | type | | Result shape returned by `sample_field_values`. |
| `FieldSchema` | type | | Schema description for a single data source field. |
| `FieldType` | type | | Supported scalar type names for data source fields. |
| `FormBlock` | type | | Data shape for a form UI block. See [Generative UI](./generative-ui.md). |
| `FormField` | type | | Data shape for one field inside a `FormBlock`. See [Generative UI](./generative-ui.md). |
| `GenerationConfig` | type | | Sampling and output limit options. See [Configuration](./configuration.md). |
| `HookEntry` | type | | Single hook handler or array of handlers for an event. See [Lifecycle hooks](./hooks.md). |
| `HookEvent` | type | | Union of all lifecycle hook event names. See [Lifecycle hooks](./hooks.md). |
| `HookHandler` | type | | Function signature for a lifecycle hook handler. See [Lifecycle hooks](./hooks.md). |
| `HookPayloads` | type | | Mapping from hook event name to its payload type. See [Lifecycle hooks](./hooks.md). |
| `HookResults` | type | | Mapping from hook event name to its return value type. See [Lifecycle hooks](./hooks.md). |
| `ImageAttachment` | type | | Image attachment data passed in a user message. See [Image support](./image-support.md). |
| `ImageAttachmentProviderOptions` | type | | Options for `imageAttachmentProvider`. See [Image support](./image-support.md). |
| `ImageConfig` | type | | Configuration for image processing and attachment limits. See [Image support](./image-support.md). |
| `ImageLimits` | type | | Maximum width, height, and byte thresholds for images. See [Image support](./image-support.md). |
| `JournalEntry` | type | | History entry recorded in the `ContextManager` journal. |
| `JsonSchemaObject` | type | | Plain JSON Schema object shape accepted as a tool input schema. |
| `LanguageModel` | type | | Core interface implemented by model transport adapters. See [Endpoint types](./providers.md). |
| `LanguageModelMiddleware` | type | | Middleware function that wraps a `LanguageModel`. See [Endpoint types](./providers.md). |
| `LoadToolProvidersResult` | type | | Aggregated tools, hooks, and failures returned by `loadToolProviders`. See [Tool providers](./tool-provider.md). |
| `MeasureOp` | type | | Aggregation operation name for a data query measure. |
| `MessagePart` | type | | Single part of a session message payload. |
| `PageAgent` | type | | Type of the agent object returned by `createPageAgent`. |
| `PendingCounts` | type | | Counts of pending scheduled jobs. See [Scheduler](./scheduler.md). |
| `PluginBlock` | type | | Data shape for a custom plugin UI block. See [Generative UI](./generative-ui.md). |
| `PostCompactPayload` | type | | Payload for the `postCompact` lifecycle hook. See [Lifecycle hooks](./hooks.md). |
| `PostToolPayload` | type | | Payload for the `postTool` lifecycle hook. See [Lifecycle hooks](./hooks.md). |
| `PostToolResult` | type | | Return value for the `postTool` lifecycle hook. See [Lifecycle hooks](./hooks.md). |
| `PreCompactPayload` | type | | Payload for the `preCompact` lifecycle hook. See [Lifecycle hooks](./hooks.md). |
| `PreCompactResult` | type | | Return value for the `preCompact` lifecycle hook. See [Lifecycle hooks](./hooks.md). |
| `PreToolDecision` | type | | Allow or block decision returned from `preTool`. See [Lifecycle hooks](./hooks.md). |
| `PreToolPayload` | type | | Payload for the `preTool` lifecycle hook. See [Lifecycle hooks](./hooks.md). |
| `PreToolResult` | type | | Return value for the `preTool` lifecycle hook. See [Lifecycle hooks](./hooks.md). |
| `ProviderFactory` | type | | Factory function that builds a `LanguageModel` from `AgentConfig`. See [Endpoint types](./providers.md). |
| `ProviderFallbackNotice` | type | | Notice emitted when a fallback provider takes over a request. |
| `ProviderOptions` | type | | Options passed to `createDataSourceProvider`. |
| `ProviderResult` | type | | Normalized response returned by a `LanguageModel` call. |
| `QueryResult` | type | | Result object returned by `runQuery`. |
| `QueuedMessage` | type | | User message queued while a turn is already running. |
| `RenderableBlock` | type | | Union of all UI blocks that can be rendered in the chat UI. See [Generative UI](./generative-ui.md). |
| `ScheduleEntry` | type | | Record representing one scheduled task. See [Scheduler](./scheduler.md). |
| `SchedulerDependencies` | type | | Dependencies passed to `createScheduler`. See [Scheduler](./scheduler.md). |
| `SchedulerRegistry` | type | | Registry handle returned by `createScheduler`. See [Scheduler](./scheduler.md). |
| `SessionConfig` | type | | Session configuration extending `AgentConfig`. See [Session handling](./session-handling.md). |
| `SessionEvent` | type | | Discriminated union of events emitted by `session.subscribeEvents()`. See [Session handling](./session-handling.md). |
| `SessionMessage` | type | | Stored and rendered representation of a chat message. |
| `SessionMessagePart` | type | | Individual content part inside a `SessionMessage`. |
| `SessionMeta` | type | | Metadata record stored alongside a persisted session. See [Session backend](./session-backend.md). |
| `SessionPreferences` | type | | Reads and writes the user's preferences of the active chat. See [Composer buttons](./attachment-providers.md#add-a-context-menu-and-save-the-choice). |
| `SessionRecordPage` | type | | Paginated slice of stored session records. See [Session backend](./session-backend.md). |
| `SessionRecordRange` | type | | Range query for reading stored session records. See [Session backend](./session-backend.md). |
| `SessionStartPayload` | type | | Payload for the `sessionStart` lifecycle hook. See [Lifecycle hooks](./hooks.md). |
| `SessionState` | type | | Snapshot of session state delivered to `session.subscribe()` listeners. |
| `SessionStore` | type | | Persistence interface implemented by session storage backends. See [Session backend](./session-backend.md). |
| `SetScheduleInput` | type | | Input shape for creating or updating a schedule entry. See [Scheduler](./scheduler.md). |
| `SkillDef` | type | | Definition of an agent skill. See [Skills](./skill.md). |
| `SkillRegistry` | type | | Async interface for loading and persisting skills. See [Skills](./skill.md). |
| `SourceEntry` | type | | Registered data source entry inside the session. |
| `SourceInfo` | type | | Descriptive metadata about a data source. |
| `SourceSummary` | type | | Compact summary of a data source exposed to the model. |
| `SpeedPreset` | type | | Union of allowed cursor speed preset names. See [Agent cursor](./action-cue.md). |
| `SummarizeFn` | type | | Function signature for a custom compaction summarizer. See [Compaction](./compaction.md). |
| `SystemPromptParts` | type | | Split static and dynamic parts of the built system prompt. |
| `TodoControllerSeam` | type | | Session controller seam used by `createTodoStore`. See [Todo tracking](./todo.md). |
| `TodoItem` | type | | Single item in the agent's todo list. See [Todo tracking](./todo.md). |
| `TodoStatus` | type | | Status union for a `TodoItem`. See [Todo tracking](./todo.md). |
| `TodoStore` | type | | Store interface returned by `createTodoStore`. See [Todo tracking](./todo.md). |
| `TOOL_ABORTED_TEXT` | constant | | Result text written when a tool call stops because the turn was aborted. |
| `ToolCallStatus` | type | | Status union (`"waiting"`, `"running"`, `"done"`) for a live tool step part. See [Custom tools](./custom-tool.md). |
| `ToolContext` | type | | Runtime context passed to tool executors. See [Custom tools](./custom-tool.md). |
| `ToolDef` | type | | Normalized tool definition exposed to the model. |
| `ToolInProgressPhraseInput` | type | | Input passed to a tool's `inProgressPhrase` formatter while waiting or running. See [Custom tools](./custom-tool.md). |
| `ToolInputSchema` | type | | Union of input schema types accepted by `CustomToolDef`. |
| `ToolOutcome` | type | | Result object returned by a tool executor. |
| `ToolProvider` | type | | Interface for an async source of tools, hooks, and attachment providers. See [Tool providers](./tool-provider.md). |
| `ToolProviderFailure` | type | | Failure entry recorded when a tool provider fails to load. See [Tool providers](./tool-provider.md). |
| `ToolStepPhraseInput` | type | | Input passed to a tool's `phrase` formatter. |
| `TurnEndPayload` | type | | Payload for the `turnEnd` lifecycle hook. See [Lifecycle hooks](./hooks.md). |
| `TurnFlushRecord` | type | | Persistence record written at the end of a turn. See [Session backend](./session-backend.md). |
| `TurnResult` | type | | Return value of `runTurn`. |
| `UIBlock` | type | | Union of interactive UI block shapes. See [Generative UI](./generative-ui.md). |
| `UnsupportedField` | type | | Record describing a data source field that cannot be queried. |
| `UserMessageInput` | type | | Accepted input shapes for sending a user message. |
| `UserPromptMerged` | type | | Merged user prompt returned by `userPrompt` hooks. See [Lifecycle hooks](./hooks.md). |
| `UserPromptPayload` | type | | Payload for the `userPrompt` lifecycle hook. See [Lifecycle hooks](./hooks.md). |
| `UserPromptResult` | type | | Return value for the `userPrompt` lifecycle hook. See [Lifecycle hooks](./hooks.md). |
| `Zod4SchemaLike` | type | | Structural type matching a Zod 4 schema for tool inputs. |
| `DateTimeCalcClock` (`./date-time`) | type | | Clock interface injected into `runDateTimeCalc` for deterministic tests. |
| `DateTimeCalcField` (`./date-time`) | type | | Supported calendar field names for `date_time_calc`. |
| `DateTimeCalcOperation` (`./date-time`) | type | | Supported operation names for `date_time_calc`. |
| `DateTimeCalculationExampleFail` (`./date-time`) | type | | Failing example entry shape for `dateTimeCalculationSkill`. |
| `DateTimeCalculationExampleOk` (`./date-time`) | type | | Passing example entry shape for `dateTimeCalculationSkill`. |
| `DateTimeCalcUnit` (`./date-time`) | type | | Supported time unit names for `date_time_calc`. |

## Helpers for package authors

These exports exist for the other `@cuatoi/web-agent-*` packages. A host app does not need them.

| Export | Kind | Signature | What it does |
|---|---|---|---|
| `assertNoTopLevelSortOrSelect` | function | `assertNoTopLevelSortOrSelect(q: DataQuery): void` | Throws if a grouped `DataQuery` sets top-level `sort` or `select`. |
| `AttachmentChip` | type | | UI chip descriptor rendered for an attached item. |
| `attachmentChipsMeta` | function | `attachmentChipsMeta(chips: AttachmentChip[]): Record<string, unknown>` | Wraps attachment chips into message metadata under `ATTACHMENT_CHIPS_KEY`. |
| `AvailableTool` | type | | Summary entry describing a tool loaded in the session. |
| `buildSystemPromptParts` | function | `buildSystemPromptParts(app: AppContext, opts?: { blockGuidelines?: string; imageInput?: boolean; toolSnippets?: string[]; skills?: SkillDef[]; toolNames?: string[]; }): SystemPromptParts` | Builds the system prompt split into static and dynamic parts for caching. |
| `buttonToMessage` | function | `buttonToMessage(prompt: string): string` | Converts a clicked quick-reply button prompt into a user message string. |
| `CommandEntry` | type | | Descriptor for a slash command shown in the command picker. |
| `Condition` | type | | Leaf filter predicate inside a `FilterExpr`. |
| `createDataSourceProvider` | function | `createDataSourceProvider(opts: ProviderOptions): DataSourceProvider` | Creates a `DataSourceProvider` from schema definitions and row loaders. |
| `DataQuerySchema` | constant | | Zod schema for validating a `DataQuery`. |
| `Dimension` | type | | Grouping dimension inside a `DataQuery`. |
| `FilterExpr` | type | | Filter expression tree inside a `DataQuery`. |
| `hasImagePayload` | function | `hasImagePayload(dataUrlOrBase64: string): boolean` | Reports whether a data URL or base64 string contains non-empty image bytes. |
| `isInteractive` | function | `isInteractive(messageIndex: number, latestIndex: number, running: boolean): boolean` | Reports whether interactive UI controls in a message should accept input. |
| `Measure` | type | | Measure definition inside a `DataQuery`. |
| `mediaTypeOf` | function | `mediaTypeOf(dataUrl: string): string` | Extracts the MIME media type from a data URL. |
| `mergePromptMeta` | function | `mergePromptMeta(base: Record<string, unknown> \| undefined, incoming: Record<string, unknown> \| undefined): Record<string, unknown> \| undefined` | Merges two `promptMeta` objects and concatenates attachment chip arrays and hidden prompt text lists. |
| `MockResponse` | type | | Single scripted response entry for `createMockProvider`. |
| `MockScript` | type | | Sequence or function of scripted responses for `createMockProvider`. |
| `ModelOption` | type | | Entry in the chat UI's model switcher list. |
| `parseSavedOutput` | function | `parseSavedOutput(text: string): { path: string; chars: number; saved: boolean; }` | Parses a saved-output notice tag from a tool result string. |
| `parseSlashInput` | function | `parseSlashInput(text: string): { name: string; argument: string; }` | Splits a `/command arg` input string into command name and argument. |
| `ProviderCallOptions` | type | | Request options passed to `LanguageModel.callModel`. |
| `readAttachmentChips` | function | `readAttachmentChips(meta: Record<string, unknown>): AttachmentChip[]` | Reads attachment chips back out of message metadata. |
| `readHiddenPromptText` | function | `readHiddenPromptText(meta: Record<string, unknown> \| undefined): string[]` | Reads hidden prompt text entries back out of message metadata. |
| `resolveModelLabel` | function | `resolveModelLabel(models: ModelOption[], id: string): string` | Resolves the display label for a model id from a `ModelOption` list. |
| `stripHiddenPromptText` | function | `stripHiddenPromptText(text: string, hidden: readonly string[]): string` | Removes each hidden prompt text entry and the newline separator core added. |
| `resolveRelativeUrl` | function | `resolveRelativeUrl(url: string, baseUrl?: string): string` | Resolves a relative URL against a base URL or the current origin. |
| `runTurn` | function | `runTurn(agent: { _client: { messages: { create(params: Record<string, unknown>, opts?: { signal?: AbortSignal; }): unknown; }; }; _model: LanguageModel; readonly modelId: string; setModel(id: string): void; buildCallOptions: (messages: ModelMessage[], overrides?: { maxOutputTokens?: number; abortSignal?: AbortSignal; }) => ProviderCallOptions; customToolDefs: CustomToolDef[]; callModel(opts: ProviderCallOptions): Promise<ProviderResult>; generate(opts: { messages: ModelMessage[]; abortSignal: AbortSignal; onStep?: () => void; }): Promise<{ text: string; response: { messages: ModelMessage[]; }; steps: { finishReason: "tool-calls" \| "stop"; usage: { inputTokens: number; outputTokens: number; cacheReadTokens?: number; cacheCreationTokens?: number; }; }[]; }>; }, cm: ContextManager, ctx: ToolContext, userInput: string \| UserMessageInput, signal: AbortSignal, cfg: AgentConfig, onStep?: () => void): Promise<TurnResult>` | Runs one complete user-to-assistant turn including tool calls and state updates. |
| `sanitizeName` | function | `sanitizeName(name: string, fallback?: string): string` | Keeps ASCII letters, digits, and `_`, replacing other characters with `_`. |
| `SAVED_OUTPUT_TAG` | constant | | Tag name used when a large tool result is truncated and saved to a file. |
| `Scalar` | type | | Scalar value type allowed in data query filters and results. |
| `ToolImage` | type | | Image payload attached to a tool outcome. |
| `ToolRenderer` | type | | Custom renderer specification for displaying tool calls in the chat UI. |
| `ToolSourceFailure` | type | | Failure entry exposed on `SessionState.toolSourceFailures`. |
| `validateDataQuery` | function | `validateDataQuery(raw: unknown): Promise<{ ok: true; value: DataQuery; } \| { ok: false; message: string; }>` | Validates a raw value against `DataQuerySchema`. |
