---
title: Lit binding API reference
---

# Lit binding API reference

This page lists every export of `@cuatoi/web-agent-lit`, grouped by the entry
point that exports it:

```ts
import { AgentChatPanel, genuiRenderers } from "@cuatoi/web-agent-lit";
import { registerTheme } from "@cuatoi/web-agent-lit/themes";
import { BUBBLE_SHADOW_HTML } from "@cuatoi/web-agent-lit/embed/bubble-shadow-template";
import { defineUiElements } from "@cuatoi/web-agent-lit/ui/registry";
```

The package entry also re-exports every export of `@cuatoi/web-agent-core`.
A name that appears in more than one table below is one export reachable
from more than one entry point.

## The package entry (`.`) — exports declared in this package

| Export | Kind | Signature | What it does |
|---|---|---|---|
| `ActionCueFn` | type |  | Await-able hook fired before a synthetic DOM action. |
| `AgentChatPanel` | class | class AgentChatPanel | The `<agent-chat-panel>` custom element: the chat panel. See [Embedding & integration](./embedding.md). |
| `AgentContextGauge` | class | class AgentContextGauge | The `<agent-context-gauge>` element: a ring that fills as the conversation uses the context window. See [Built-in chat panel features](./chat-panel-features.md). |
| `agentCursor` | constant |  | The page's cursor overlay instance: a proxy that creates the real overlay on first use. |
| `AgentCursor` | type |  | The public shape of the agent cursor overlay owned by `agent-cursor.ts`. |
| `AgentMessageView` | class | class AgentMessageView | The `<agent-message-view>` element: one message and its tool step rows. |
| `AgentScheduleClock` | class | class AgentScheduleClock | The `<agent-schedule-clock>` element: the pending schedule and reminder badge. |
| `AgentTodoIndicator` | class | class AgentTodoIndicator | The `<agent-todo-indicator>` element: the not-done todo count and its hover list. |
| `BlockRenderer` | type |  | One block renderer: the block types it handles, the render function and an optional prompt snippet. |
| `BlockRendererRegistry` | class | class BlockRendererRegistry | Maps a block type to its renderer and renders blocks; a block type with no renderer gets a fallback container. |
| `ChatSuggestion` | type |  | One prompt-suggestion button shown on an empty chat session. |
| `Component` | class | class Component | Minimal base class for the package's custom elements: `template()`, `requestUpdate()` and `updateComplete`. |
| `ConfirmScrimDetail` | type |  | Detail shown by the confirm scrim. |
| `createActionCue` | function | createActionCue(deps: CueActionDeps): ActionCueFn | Builds the action-cue function that cues the cursor before a synthetic DOM action. |
| `createConfirmScrim` | function | createConfirmScrim(panelEl: HTMLElement): (detail: ConfirmScrimDetail) => Promise<boolean> | Builds the confirm overlay for an "ask"-tier tool call, mounted inside the panel element, and resolves to the user's answer. |
| `CueActionDeps` | type |  | What `createActionCue` needs from the panel that owns the cursor. |
| `defaultRenderers` | constant |  | Back-compat alias for hosts that still use `defaultRenderers`, and the bubble's default when a host sets no `renderers`. |
| `defineUiElements` | function | defineUiElements(): void | Registers the default UI elements. |
| `DemoWindowState` | type |  | Demo/gallery-only: the message-window state a scripted gallery tile needs, so `gallery.html` can render the message-window states as static tiles with no live session. |
| `describeThing` | function | describeThing(desc: string): string | Turns a `DomAdapter.describeElement()` result such as `button "Save"` into `the button "Save"`. |
| `generativeUiRenderer` | constant |  | The `BlockRenderer` for `form` and `buttons` blocks. |
| `genuiRenderers` | constant |  | Genui (form/buttons) renderers — spread into a host panel's `renderers`, parallel to charting's `chartingRenderers`. |
| `getAgentCursor` | function | getAgentCursor(): AgentCursor | Returns the cursor overlay, creating it on first call. |
| `html` | constant |  | Interprets a template literal as an HTML template that can efficiently render to and update a container. |
| `iconNode` | function | iconNode(name: string): Element | Returns the icon node the default `<wa-*>` elements draw. |
| `MessagePart` | type |  | An ordered, renderable piece of an assistant message. |
| `nothing` | constant |  | A sentinel value that signals a ChildPart to fully clear its content. |
| `PanelScreen` | type |  | A host or feature package screen plugged into `<agent-chat-panel>`. |
| `PanelScreenContext` | type |  | Context passed to a panel screen's render function. |
| `render` | constant |  | Renders a value, usually a lit-html TemplateResult, to the container. |
| `renderBlocks` | function | renderBlocks(blocks: RenderableBlock[], opts?: { registry?: BlockRendererRegistry; disabled?: boolean; dataSource?: DataSourceProvider; }): Node[] | Renders each block to a DOM node through a renderer registry. |
| `renderBlocksToElement` | function | renderBlocksToElement(container: HTMLElement, blocks: RenderableBlock[], opts?: { registry?: BlockRendererRegistry; disabled?: boolean; dataSource?: DataSourceProvider; }): void | Renders blocks into a container, replacing its children. |
| `RenderCtx` | type |  | What a renderer gets besides the block: `disabled` and `dataSource`. |
| `scheduleSummary` | function | scheduleSummary(schedules: number, reminders: number): string | Builds the schedule clock's tooltip and accessible name, for example `2 schedules, 1 reminder. Use /schedule-list to see or cancel them.`. |
| `SendOutcome` | type |  | What `AgentChatPanel.send()` actually did with the input, so a host outside the panel can report the truth instead of assuming a message was posted. |
| `styles` | constant |  | The package's base `wa-*` stylesheet text: panel-root and composer layout rules. |
| `svg` | constant |  | Interprets a template literal as an SVG fragment that can efficiently render to and update a container. |
| `ToolPhraseDef` | type |  | What the thread reads off `session.availableTools()` to render a tool's own step line. |
| `WaButtonVariant` | type |  | `<wa-button>` visual variant. |
| `WaCheckedChangeDetail` | type |  | `detail` of `<wa-checkbox>`'s `checked-change` event. |
| `WaElementEntry` | type |  | A tag name and the class a registry registers under it. |
| `WaMenuItem` | type |  | One `<wa-menu>` entry. |
| `WaSelectDetail` | type |  | `detail` of `<wa-menu>`'s `select` event. |
| `WaValueInputDetail` | type |  | `detail` of `value-input` from `<wa-text-input>` and `<wa-text-area>`. |
| `WebAgentBubble` | class | class WebAgentBubble | The `<web-agent-bubble>` custom element: the floating launcher and its panel container. See [Embedding & integration](./embedding.md). |

## The package entry (`.`) — re-exports from core

| Export | Kind | Signature | What it does |
|---|---|---|---|
| `AgentConfig` | type |  | Re-exported from `@cuatoi/web-agent-core`. See the [core API reference](https://github.com/cuatoi-dev/web-agent/blob/main/packages/web-agent-core/docs/api-reference.md). |
| `AgentHooks` | type |  | Re-exported from `@cuatoi/web-agent-core`. See the [core API reference](https://github.com/cuatoi-dev/web-agent/blob/main/packages/web-agent-core/docs/api-reference.md). |
| `AgentSession` | type |  | Re-exported from `@cuatoi/web-agent-core`. See the [core API reference](https://github.com/cuatoi-dev/web-agent/blob/main/packages/web-agent-core/docs/api-reference.md). |
| `Aggregation` | type |  | Re-exported from `@cuatoi/web-agent-core`. See the [core API reference](https://github.com/cuatoi-dev/web-agent/blob/main/packages/web-agent-core/docs/api-reference.md). |
| `AppContext` | type |  | Re-exported from `@cuatoi/web-agent-core`. See the [core API reference](https://github.com/cuatoi-dev/web-agent/blob/main/packages/web-agent-core/docs/api-reference.md). |
| `assertImagePayload` | function | assertImagePayload(dataUrlOrBase64: string): void | Re-exported from `@cuatoi/web-agent-core`. See the [core API reference](https://github.com/cuatoi-dev/web-agent/blob/main/packages/web-agent-core/docs/api-reference.md). |
| `assertNoTopLevelSortOrSelect` | function | assertNoTopLevelSortOrSelect(q: DataQuery): void | Re-exported from `@cuatoi/web-agent-core`. See the [core API reference](https://github.com/cuatoi-dev/web-agent/blob/main/packages/web-agent-core/docs/api-reference.md). |
| `ATTACHMENT_CHIPS_KEY` | constant |  | Re-exported from `@cuatoi/web-agent-core`. See the [core API reference](https://github.com/cuatoi-dev/web-agent/blob/main/packages/web-agent-core/docs/api-reference.md). |
| `AttachmentChip` | type |  | Re-exported from `@cuatoi/web-agent-core`. See the [core API reference](https://github.com/cuatoi-dev/web-agent/blob/main/packages/web-agent-core/docs/api-reference.md). |
| `attachmentChipsMeta` | function | attachmentChipsMeta(chips: AttachmentChip[]): Record<string, unknown> | Re-exported from `@cuatoi/web-agent-core`. See the [core API reference](https://github.com/cuatoi-dev/web-agent/blob/main/packages/web-agent-core/docs/api-reference.md). |
| `AttachmentProvider` | type |  | Re-exported from `@cuatoi/web-agent-core`. See the [core API reference](https://github.com/cuatoi-dev/web-agent/blob/main/packages/web-agent-core/docs/api-reference.md). |
| `AttachmentProviderView` | type |  | Re-exported from `@cuatoi/web-agent-core`. See the [core API reference](https://github.com/cuatoi-dev/web-agent/blob/main/packages/web-agent-core/docs/api-reference.md). |
| `AuditEntry` | type |  | Re-exported from `@cuatoi/web-agent-core`. See the [core API reference](https://github.com/cuatoi-dev/web-agent/blob/main/packages/web-agent-core/docs/api-reference.md). |
| `AvailableTool` | type |  | Re-exported from `@cuatoi/web-agent-core`. See the [core API reference](https://github.com/cuatoi-dev/web-agent/blob/main/packages/web-agent-core/docs/api-reference.md). |
| `buildSystemPrompt` | function | buildSystemPrompt(app: AppContext, opts?: { blockGuidelines?: string; imageInput?: boolean; toolSnippets?: string[]; skills?: SkillDef[]; toolNames?: string[]; }): string | Re-exported from `@cuatoi/web-agent-core`. See the [core API reference](https://github.com/cuatoi-dev/web-agent/blob/main/packages/web-agent-core/docs/api-reference.md). |
| `buildSystemPromptParts` | function | buildSystemPromptParts(app: AppContext, opts?: { blockGuidelines?: string; imageInput?: boolean; toolSnippets?: string[]; skills?: SkillDef[]; toolNames?: string[]; }): SystemPromptParts | Re-exported from `@cuatoi/web-agent-core`. See the [core API reference](https://github.com/cuatoi-dev/web-agent/blob/main/packages/web-agent-core/docs/api-reference.md). |
| `buildTools` | function | buildTools(ctx: ToolContext, defs: CustomToolDef[]): { tools: Tool[]; executors: Record<string, ToolExecutor>; } | Re-exported from `@cuatoi/web-agent-core`. See the [core API reference](https://github.com/cuatoi-dev/web-agent/blob/main/packages/web-agent-core/docs/api-reference.md). |
| `ButtonsBlock` | type |  | Re-exported from `@cuatoi/web-agent-core`. See the [core API reference](https://github.com/cuatoi-dev/web-agent/blob/main/packages/web-agent-core/docs/api-reference.md). |
| `ButtonsBlockSchema` | constant |  | Re-exported from `@cuatoi/web-agent-core`. See the [core API reference](https://github.com/cuatoi-dev/web-agent/blob/main/packages/web-agent-core/docs/api-reference.md). |
| `buttonToMessage` | function | buttonToMessage(prompt: string): string | Re-exported from `@cuatoi/web-agent-core`. See the [core API reference](https://github.com/cuatoi-dev/web-agent/blob/main/packages/web-agent-core/docs/api-reference.md). |
| `calcInputSchema` | constant |  | Re-exported from `@cuatoi/web-agent-core`. See the [core API reference](https://github.com/cuatoi-dev/web-agent/blob/main/packages/web-agent-core/docs/api-reference.md). |
| `calcTool` | constant |  | Re-exported from `@cuatoi/web-agent-core`. See the [core API reference](https://github.com/cuatoi-dev/web-agent/blob/main/packages/web-agent-core/docs/api-reference.md). |
| `calculationSkill` | constant |  | Re-exported from `@cuatoi/web-agent-core`. See the [core API reference](https://github.com/cuatoi-dev/web-agent/blob/main/packages/web-agent-core/docs/api-reference.md). |
| `CommandEntry` | type |  | Re-exported from `@cuatoi/web-agent-core`. See the [core API reference](https://github.com/cuatoi-dev/web-agent/blob/main/packages/web-agent-core/docs/api-reference.md). |
| `CompactionError` | class | class CompactionError | Re-exported from `@cuatoi/web-agent-core`. See the [core API reference](https://github.com/cuatoi-dev/web-agent/blob/main/packages/web-agent-core/docs/api-reference.md). |
| `CompactionObserver` | type |  | Re-exported from `@cuatoi/web-agent-core`. See the [core API reference](https://github.com/cuatoi-dev/web-agent/blob/main/packages/web-agent-core/docs/api-reference.md). |
| `CompactionOutcome` | type |  | Re-exported from `@cuatoi/web-agent-core`. See the [core API reference](https://github.com/cuatoi-dev/web-agent/blob/main/packages/web-agent-core/docs/api-reference.md). |
| `CompactionRequestOutcome` | type |  | Re-exported from `@cuatoi/web-agent-core`. See the [core API reference](https://github.com/cuatoi-dev/web-agent/blob/main/packages/web-agent-core/docs/api-reference.md). |
| `CompactionResult` | type |  | Re-exported from `@cuatoi/web-agent-core`. See the [core API reference](https://github.com/cuatoi-dev/web-agent/blob/main/packages/web-agent-core/docs/api-reference.md). |
| `CompactionRowStatus` | type |  | Re-exported from `@cuatoi/web-agent-core`. See the [core API reference](https://github.com/cuatoi-dev/web-agent/blob/main/packages/web-agent-core/docs/api-reference.md). |
| `CompactionStats` | type |  | Re-exported from `@cuatoi/web-agent-core`. See the [core API reference](https://github.com/cuatoi-dev/web-agent/blob/main/packages/web-agent-core/docs/api-reference.md). |
| `compactionTools` | function | compactionTools(): CustomToolDef[] | Re-exported from `@cuatoi/web-agent-core`. See the [core API reference](https://github.com/cuatoi-dev/web-agent/blob/main/packages/web-agent-core/docs/api-reference.md). |
| `Condition` | type |  | Re-exported from `@cuatoi/web-agent-core`. See the [core API reference](https://github.com/cuatoi-dev/web-agent/blob/main/packages/web-agent-core/docs/api-reference.md). |
| `ConfirmInteractionDetail` | type |  | Re-exported from `@cuatoi/web-agent-core`. See the [core API reference](https://github.com/cuatoi-dev/web-agent/blob/main/packages/web-agent-core/docs/api-reference.md). |
| `ContextConfig` | type |  | Re-exported from `@cuatoi/web-agent-core`. See the [core API reference](https://github.com/cuatoi-dev/web-agent/blob/main/packages/web-agent-core/docs/api-reference.md). |
| `ContextManager` | class | class ContextManager | Re-exported from `@cuatoi/web-agent-core`. See the [core API reference](https://github.com/cuatoi-dev/web-agent/blob/main/packages/web-agent-core/docs/api-reference.md). |
| `coreSkills` | function | coreSkills(): SkillDef[] | Re-exported from `@cuatoi/web-agent-core`. See the [core API reference](https://github.com/cuatoi-dev/web-agent/blob/main/packages/web-agent-core/docs/api-reference.md). |
| `createAgentSession` | function | createAgentSession(config: SessionConfig): AgentSession | Re-exported from `@cuatoi/web-agent-core`. See the [core API reference](https://github.com/cuatoi-dev/web-agent/blob/main/packages/web-agent-core/docs/api-reference.md). |
| `createAnthropicLanguageModel` | function | createAnthropicLanguageModel(cfg: AgentConfig, opts?: { fetch?: (input: RequestInfo \| URL, init?: RequestInit) => Promise<Response>; }): AnthropicLanguageModel | Re-exported from `@cuatoi/web-agent-core`. See the [core API reference](https://github.com/cuatoi-dev/web-agent/blob/main/packages/web-agent-core/docs/api-reference.md). |
| `createDataSourceProvider` | function | createDataSourceProvider(opts: ProviderOptions): DataSourceProvider | Re-exported from `@cuatoi/web-agent-core`. See the [core API reference](https://github.com/cuatoi-dev/web-agent/blob/main/packages/web-agent-core/docs/api-reference.md). |
| `createFallbackProviderFactory` | function | createFallbackProviderFactory(entries: FallbackChainEntry[]): ProviderFactory | Re-exported from `@cuatoi/web-agent-core`. See the [core API reference](https://github.com/cuatoi-dev/web-agent/blob/main/packages/web-agent-core/docs/api-reference.md). |
| `createGeminiLanguageModel` | function | createGeminiLanguageModel(cfg: AgentConfig, opts?: { fetch?: (input: RequestInfo \| URL, init?: RequestInit) => Promise<Response>; }): GeminiLanguageModel | Re-exported from `@cuatoi/web-agent-core`. See the [core API reference](https://github.com/cuatoi-dev/web-agent/blob/main/packages/web-agent-core/docs/api-reference.md). |
| `createMockProvider` | function | createMockProvider(script: MockScript, opts?: { provider?: string; modelId?: string; }): LanguageModel | Re-exported from `@cuatoi/web-agent-core`. See the [core API reference](https://github.com/cuatoi-dev/web-agent/blob/main/packages/web-agent-core/docs/api-reference.md). |
| `createOpenAILanguageModel` | function | createOpenAILanguageModel(cfg: AgentConfig, opts?: { fetch?: (input: RequestInfo \| URL, init?: RequestInit) => Promise<Response>; }): OpenAILanguageModel | Re-exported from `@cuatoi/web-agent-core`. See the [core API reference](https://github.com/cuatoi-dev/web-agent/blob/main/packages/web-agent-core/docs/api-reference.md). |
| `createPageAgent` | function | createPageAgent(cfg: AgentConfig, ctx: ToolContext, cm: ContextManager): { _client: { messages: { create(params: Record<string, unknown>, opts?: { signal?: AbortSignal; }): unknown; }; }; _model: LanguageModel; readonly modelId: string; setModel(id: string): void; buildCallOptions: (messages: ModelMessage[], overrides?: { maxOutputTokens?: number; abortSignal?: AbortSignal; }) => ProviderCallOptions; customToolDefs: CustomToolDef[]; callModel(opts: ProviderCallOptions): Promise<ProviderResult>; generate(opts: { messages: ModelMessage[]; abortSignal: AbortSignal; onStep?: () => void; }): Promise<{ text: string; response: { messages: ModelMessage[]; }; steps: { finishReason: "tool-calls" \| "stop"; usage: { inputTokens: number; outputTokens: number; cacheReadTokens?: number; cacheCreationTokens?: number; }; }[]; }>; } | Re-exported from `@cuatoi/web-agent-core`. See the [core API reference](https://github.com/cuatoi-dev/web-agent/blob/main/packages/web-agent-core/docs/api-reference.md). |
| `createScheduler` | function | createScheduler(deps: SchedulerDependencies): SchedulerRegistry | Re-exported from `@cuatoi/web-agent-core`. See the [core API reference](https://github.com/cuatoi-dev/web-agent/blob/main/packages/web-agent-core/docs/api-reference.md). |
| `createTodoStore` | function | createTodoStore(options?: CreateTodoStoreOptions): TodoStore | Re-exported from `@cuatoi/web-agent-core`. See the [core API reference](https://github.com/cuatoi-dev/web-agent/blob/main/packages/web-agent-core/docs/api-reference.md). |
| `CueKind` | type |  | Re-exported from `@cuatoi/web-agent-core`. See the [core API reference](https://github.com/cuatoi-dev/web-agent/blob/main/packages/web-agent-core/docs/api-reference.md). |
| `CuesConfig` | type |  | Re-exported from `@cuatoi/web-agent-core`. See the [core API reference](https://github.com/cuatoi-dev/web-agent/blob/main/packages/web-agent-core/docs/api-reference.md). |
| `CustomToolDef` | type |  | Re-exported from `@cuatoi/web-agent-core`. See the [core API reference](https://github.com/cuatoi-dev/web-agent/blob/main/packages/web-agent-core/docs/api-reference.md). |
| `DataQuery` | type |  | Re-exported from `@cuatoi/web-agent-core`. See the [core API reference](https://github.com/cuatoi-dev/web-agent/blob/main/packages/web-agent-core/docs/api-reference.md). |
| `DataQuerySchema` | constant |  | Re-exported from `@cuatoi/web-agent-core`. See the [core API reference](https://github.com/cuatoi-dev/web-agent/blob/main/packages/web-agent-core/docs/api-reference.md). |
| `DataSourceProvider` | type |  | Re-exported from `@cuatoi/web-agent-core`. See the [core API reference](https://github.com/cuatoi-dev/web-agent/blob/main/packages/web-agent-core/docs/api-reference.md). |
| `dataTools` | function | dataTools(): CustomToolDef[] | Re-exported from `@cuatoi/web-agent-core`. See the [core API reference](https://github.com/cuatoi-dev/web-agent/blob/main/packages/web-agent-core/docs/api-reference.md). |
| `DEFAULT_CONFIG` | constant |  | Re-exported from `@cuatoi/web-agent-core`. See the [core API reference](https://github.com/cuatoi-dev/web-agent/blob/main/packages/web-agent-core/docs/api-reference.md). |
| `DEFAULT_WIDE_SOURCE_FIELD_THRESHOLD` | constant |  | Re-exported from `@cuatoi/web-agent-core`. See the [core API reference](https://github.com/cuatoi-dev/web-agent/blob/main/packages/web-agent-core/docs/api-reference.md). |
| `defaultBaseURLFor` | function | defaultBaseURLFor(type: "anthropic" \| "openai" \| "gemini"): string | Re-exported from `@cuatoi/web-agent-core`. See the [core API reference](https://github.com/cuatoi-dev/web-agent/blob/main/packages/web-agent-core/docs/api-reference.md). |
| `defaultTools` | function | defaultTools(ctx: ToolContext): CustomToolDef[] | Re-exported from `@cuatoi/web-agent-core`. See the [core API reference](https://github.com/cuatoi-dev/web-agent/blob/main/packages/web-agent-core/docs/api-reference.md). |
| `Dimension` | type |  | Re-exported from `@cuatoi/web-agent-core`. See the [core API reference](https://github.com/cuatoi-dev/web-agent/blob/main/packages/web-agent-core/docs/api-reference.md). |
| `downscaleToolImage` | function | downscaleToolImage(dataUrl: string): Promise<string> | Re-exported from `@cuatoi/web-agent-core`. See the [core API reference](https://github.com/cuatoi-dev/web-agent/blob/main/packages/web-agent-core/docs/api-reference.md). |
| `ECHO_SCRIPT` | constant |  | Re-exported from `@cuatoi/web-agent-core`. See the [core API reference](https://github.com/cuatoi-dev/web-agent/blob/main/packages/web-agent-core/docs/api-reference.md). |
| `ErrorCardBlock` | type |  | Re-exported from `@cuatoi/web-agent-core`. See the [core API reference](https://github.com/cuatoi-dev/web-agent/blob/main/packages/web-agent-core/docs/api-reference.md). |
| `FallbackChainEntry` | type |  | Re-exported from `@cuatoi/web-agent-core`. See the [core API reference](https://github.com/cuatoi-dev/web-agent/blob/main/packages/web-agent-core/docs/api-reference.md). |
| `FieldAllowEntry` | type |  | Re-exported from `@cuatoi/web-agent-core`. See the [core API reference](https://github.com/cuatoi-dev/web-agent/blob/main/packages/web-agent-core/docs/api-reference.md). |
| `FieldDetailsQuery` | type |  | Re-exported from `@cuatoi/web-agent-core`. See the [core API reference](https://github.com/cuatoi-dev/web-agent/blob/main/packages/web-agent-core/docs/api-reference.md). |
| `FieldDetailsResult` | type |  | Re-exported from `@cuatoi/web-agent-core`. See the [core API reference](https://github.com/cuatoi-dev/web-agent/blob/main/packages/web-agent-core/docs/api-reference.md). |
| `FieldSampleQuery` | type |  | Re-exported from `@cuatoi/web-agent-core`. See the [core API reference](https://github.com/cuatoi-dev/web-agent/blob/main/packages/web-agent-core/docs/api-reference.md). |
| `FieldSampleResult` | type |  | Re-exported from `@cuatoi/web-agent-core`. See the [core API reference](https://github.com/cuatoi-dev/web-agent/blob/main/packages/web-agent-core/docs/api-reference.md). |
| `FieldSchema` | type |  | Re-exported from `@cuatoi/web-agent-core`. See the [core API reference](https://github.com/cuatoi-dev/web-agent/blob/main/packages/web-agent-core/docs/api-reference.md). |
| `FieldType` | type |  | Re-exported from `@cuatoi/web-agent-core`. See the [core API reference](https://github.com/cuatoi-dev/web-agent/blob/main/packages/web-agent-core/docs/api-reference.md). |
| `FilterExpr` | type |  | Re-exported from `@cuatoi/web-agent-core`. See the [core API reference](https://github.com/cuatoi-dev/web-agent/blob/main/packages/web-agent-core/docs/api-reference.md). |
| `FORM_FIELD_DEFS` | constant |  | Re-exported from `@cuatoi/web-agent-core`. See the [core API reference](https://github.com/cuatoi-dev/web-agent/blob/main/packages/web-agent-core/docs/api-reference.md). |
| `formatHumanDuration` | function | formatHumanDuration(ms: number): string | Re-exported from `@cuatoi/web-agent-core`. See the [core API reference](https://github.com/cuatoi-dev/web-agent/blob/main/packages/web-agent-core/docs/api-reference.md). |
| `formatHumanEvery` | function | formatHumanEvery(spec: unknown): string | Re-exported from `@cuatoi/web-agent-core`. See the [core API reference](https://github.com/cuatoi-dev/web-agent/blob/main/packages/web-agent-core/docs/api-reference.md). |
| `formatMs` | function | formatMs(ms: number): string | Re-exported from `@cuatoi/web-agent-core`. See the [core API reference](https://github.com/cuatoi-dev/web-agent/blob/main/packages/web-agent-core/docs/api-reference.md). |
| `FormBlock` | type |  | Re-exported from `@cuatoi/web-agent-core`. See the [core API reference](https://github.com/cuatoi-dev/web-agent/blob/main/packages/web-agent-core/docs/api-reference.md). |
| `FormBlockSchema` | constant |  | Re-exported from `@cuatoi/web-agent-core`. See the [core API reference](https://github.com/cuatoi-dev/web-agent/blob/main/packages/web-agent-core/docs/api-reference.md). |
| `FormField` | type |  | Re-exported from `@cuatoi/web-agent-core`. See the [core API reference](https://github.com/cuatoi-dev/web-agent/blob/main/packages/web-agent-core/docs/api-reference.md). |
| `FormFieldSchema` | constant |  | Re-exported from `@cuatoi/web-agent-core`. See the [core API reference](https://github.com/cuatoi-dev/web-agent/blob/main/packages/web-agent-core/docs/api-reference.md). |
| `formSubmitToMessage` | function | formSubmitToMessage(id: string, values: Record<string, unknown>): string | Re-exported from `@cuatoi/web-agent-core`. See the [core API reference](https://github.com/cuatoi-dev/web-agent/blob/main/packages/web-agent-core/docs/api-reference.md). |
| `GenerationConfig` | type |  | Re-exported from `@cuatoi/web-agent-core`. See the [core API reference](https://github.com/cuatoi-dev/web-agent/blob/main/packages/web-agent-core/docs/api-reference.md). |
| `genuiTools` | function | genuiTools(): CustomToolDef[] | Re-exported from `@cuatoi/web-agent-core`. See the [core API reference](https://github.com/cuatoi-dev/web-agent/blob/main/packages/web-agent-core/docs/api-reference.md). |
| `GET_FIELD_DETAILS_DEF` | constant |  | Re-exported from `@cuatoi/web-agent-core`. See the [core API reference](https://github.com/cuatoi-dev/web-agent/blob/main/packages/web-agent-core/docs/api-reference.md). |
| `hasImagePayload` | function | hasImagePayload(dataUrlOrBase64: string): boolean | Re-exported from `@cuatoi/web-agent-core`. See the [core API reference](https://github.com/cuatoi-dev/web-agent/blob/main/packages/web-agent-core/docs/api-reference.md). |
| `HookEntry` | type |  | Re-exported from `@cuatoi/web-agent-core`. See the [core API reference](https://github.com/cuatoi-dev/web-agent/blob/main/packages/web-agent-core/docs/api-reference.md). |
| `HookEvent` | type |  | Re-exported from `@cuatoi/web-agent-core`. See the [core API reference](https://github.com/cuatoi-dev/web-agent/blob/main/packages/web-agent-core/docs/api-reference.md). |
| `HookHandler` | type |  | Re-exported from `@cuatoi/web-agent-core`. See the [core API reference](https://github.com/cuatoi-dev/web-agent/blob/main/packages/web-agent-core/docs/api-reference.md). |
| `HookPayloads` | type |  | Re-exported from `@cuatoi/web-agent-core`. See the [core API reference](https://github.com/cuatoi-dev/web-agent/blob/main/packages/web-agent-core/docs/api-reference.md). |
| `HookResults` | type |  | Re-exported from `@cuatoi/web-agent-core`. See the [core API reference](https://github.com/cuatoi-dev/web-agent/blob/main/packages/web-agent-core/docs/api-reference.md). |
| `IdbSessionStore` | class | class IdbSessionStore | Re-exported from `@cuatoi/web-agent-core`. See the [core API reference](https://github.com/cuatoi-dev/web-agent/blob/main/packages/web-agent-core/docs/api-reference.md). |
| `ImageAttachment` | type |  | Re-exported from `@cuatoi/web-agent-core`. See the [core API reference](https://github.com/cuatoi-dev/web-agent/blob/main/packages/web-agent-core/docs/api-reference.md). |
| `imageAttachmentProvider` | function | imageAttachmentProvider(opts?: ImageAttachmentProviderOptions): AttachmentProvider | Re-exported from `@cuatoi/web-agent-core`. See the [core API reference](https://github.com/cuatoi-dev/web-agent/blob/main/packages/web-agent-core/docs/api-reference.md). |
| `ImageAttachmentProviderOptions` | type |  | Re-exported from `@cuatoi/web-agent-core`. See the [core API reference](https://github.com/cuatoi-dev/web-agent/blob/main/packages/web-agent-core/docs/api-reference.md). |
| `ImageConfig` | type |  | Re-exported from `@cuatoi/web-agent-core`. See the [core API reference](https://github.com/cuatoi-dev/web-agent/blob/main/packages/web-agent-core/docs/api-reference.md). |
| `ImageLimits` | type |  | Re-exported from `@cuatoi/web-agent-core`. See the [core API reference](https://github.com/cuatoi-dev/web-agent/blob/main/packages/web-agent-core/docs/api-reference.md). |
| `imageReachesModel` | function | imageReachesModel(imageInputEnabled?: boolean, supportsVision?: boolean): boolean | Re-exported from `@cuatoi/web-agent-core`. See the [core API reference](https://github.com/cuatoi-dev/web-agent/blob/main/packages/web-agent-core/docs/api-reference.md). |
| `isInteractive` | function | isInteractive(messageIndex: number, latestIndex: number, running: boolean): boolean | Re-exported from `@cuatoi/web-agent-core`. See the [core API reference](https://github.com/cuatoi-dev/web-agent/blob/main/packages/web-agent-core/docs/api-reference.md). |
| `JournalEntry` | type |  | Re-exported from `@cuatoi/web-agent-core`. See the [core API reference](https://github.com/cuatoi-dev/web-agent/blob/main/packages/web-agent-core/docs/api-reference.md). |
| `JsonSchemaObject` | type |  | Re-exported from `@cuatoi/web-agent-core`. See the [core API reference](https://github.com/cuatoi-dev/web-agent/blob/main/packages/web-agent-core/docs/api-reference.md). |
| `LanguageModel` | type |  | Re-exported from `@cuatoi/web-agent-core`. See the [core API reference](https://github.com/cuatoi-dev/web-agent/blob/main/packages/web-agent-core/docs/api-reference.md). |
| `LanguageModelMiddleware` | type |  | Re-exported from `@cuatoi/web-agent-core`. See the [core API reference](https://github.com/cuatoi-dev/web-agent/blob/main/packages/web-agent-core/docs/api-reference.md). |
| `loadToolProviders` | function | loadToolProviders(providers: ToolProvider[]): Promise<LoadToolProvidersResult> | Re-exported from `@cuatoi/web-agent-core`. See the [core API reference](https://github.com/cuatoi-dev/web-agent/blob/main/packages/web-agent-core/docs/api-reference.md). |
| `LoadToolProvidersResult` | type |  | Re-exported from `@cuatoi/web-agent-core`. See the [core API reference](https://github.com/cuatoi-dev/web-agent/blob/main/packages/web-agent-core/docs/api-reference.md). |
| `LocalStorageSkillRegistry` | class | class LocalStorageSkillRegistry | Re-exported from `@cuatoi/web-agent-core`. See the [core API reference](https://github.com/cuatoi-dev/web-agent/blob/main/packages/web-agent-core/docs/api-reference.md). |
| `MAX_CALC_EXPRESSION_LENGTH` | constant |  | Re-exported from `@cuatoi/web-agent-core`. See the [core API reference](https://github.com/cuatoi-dev/web-agent/blob/main/packages/web-agent-core/docs/api-reference.md). |
| `MAX_CALC_OUTPUT_LENGTH` | constant |  | Re-exported from `@cuatoi/web-agent-core`. See the [core API reference](https://github.com/cuatoi-dev/web-agent/blob/main/packages/web-agent-core/docs/api-reference.md). |
| `MAX_CALC_TIMEOUT_MS` | constant |  | Re-exported from `@cuatoi/web-agent-core`. See the [core API reference](https://github.com/cuatoi-dev/web-agent/blob/main/packages/web-agent-core/docs/api-reference.md). |
| `Measure` | type |  | Re-exported from `@cuatoi/web-agent-core`. See the [core API reference](https://github.com/cuatoi-dev/web-agent/blob/main/packages/web-agent-core/docs/api-reference.md). |
| `MeasureOp` | type |  | Re-exported from `@cuatoi/web-agent-core`. See the [core API reference](https://github.com/cuatoi-dev/web-agent/blob/main/packages/web-agent-core/docs/api-reference.md). |
| `mediaTypeOf` | function | mediaTypeOf(dataUrl: string): string | Re-exported from `@cuatoi/web-agent-core`. See the [core API reference](https://github.com/cuatoi-dev/web-agent/blob/main/packages/web-agent-core/docs/api-reference.md). |
| `MockResponse` | type |  | Re-exported from `@cuatoi/web-agent-core`. See the [core API reference](https://github.com/cuatoi-dev/web-agent/blob/main/packages/web-agent-core/docs/api-reference.md). |
| `MockScript` | type |  | Re-exported from `@cuatoi/web-agent-core`. See the [core API reference](https://github.com/cuatoi-dev/web-agent/blob/main/packages/web-agent-core/docs/api-reference.md). |
| `ModelOption` | type |  | Re-exported from `@cuatoi/web-agent-core`. See the [core API reference](https://github.com/cuatoi-dev/web-agent/blob/main/packages/web-agent-core/docs/api-reference.md). |
| `modelSupportsVision` | function | modelSupportsVision(endpointType: string, model: string): boolean | Re-exported from `@cuatoi/web-agent-core`. See the [core API reference](https://github.com/cuatoi-dev/web-agent/blob/main/packages/web-agent-core/docs/api-reference.md). |
| `PageAgent` | type |  | Re-exported from `@cuatoi/web-agent-core`. See the [core API reference](https://github.com/cuatoi-dev/web-agent/blob/main/packages/web-agent-core/docs/api-reference.md). |
| `parseEvery` | function | parseEvery(spec: unknown): { ms: number; } \| { error: string; } | Re-exported from `@cuatoi/web-agent-core`. See the [core API reference](https://github.com/cuatoi-dev/web-agent/blob/main/packages/web-agent-core/docs/api-reference.md). |
| `parseSavedOutput` | function | parseSavedOutput(text: string): { path: string; chars: number; saved: boolean; } | Re-exported from `@cuatoi/web-agent-core`. See the [core API reference](https://github.com/cuatoi-dev/web-agent/blob/main/packages/web-agent-core/docs/api-reference.md). |
| `parseSlashInput` | function | parseSlashInput(text: string): { name: string; argument: string; } | Re-exported from `@cuatoi/web-agent-core`. See the [core API reference](https://github.com/cuatoi-dev/web-agent/blob/main/packages/web-agent-core/docs/api-reference.md). |
| `PendingCounts` | type |  | Re-exported from `@cuatoi/web-agent-core`. See the [core API reference](https://github.com/cuatoi-dev/web-agent/blob/main/packages/web-agent-core/docs/api-reference.md). |
| `PluginBlock` | type |  | Re-exported from `@cuatoi/web-agent-core`. See the [core API reference](https://github.com/cuatoi-dev/web-agent/blob/main/packages/web-agent-core/docs/api-reference.md). |
| `PluginBlockSchema` | constant |  | Re-exported from `@cuatoi/web-agent-core`. See the [core API reference](https://github.com/cuatoi-dev/web-agent/blob/main/packages/web-agent-core/docs/api-reference.md). |
| `PostCompactPayload` | type |  | Re-exported from `@cuatoi/web-agent-core`. See the [core API reference](https://github.com/cuatoi-dev/web-agent/blob/main/packages/web-agent-core/docs/api-reference.md). |
| `PostToolPayload` | type |  | Re-exported from `@cuatoi/web-agent-core`. See the [core API reference](https://github.com/cuatoi-dev/web-agent/blob/main/packages/web-agent-core/docs/api-reference.md). |
| `PostToolResult` | type |  | Re-exported from `@cuatoi/web-agent-core`. See the [core API reference](https://github.com/cuatoi-dev/web-agent/blob/main/packages/web-agent-core/docs/api-reference.md). |
| `PreCompactPayload` | type |  | Re-exported from `@cuatoi/web-agent-core`. See the [core API reference](https://github.com/cuatoi-dev/web-agent/blob/main/packages/web-agent-core/docs/api-reference.md). |
| `PreCompactResult` | type |  | Re-exported from `@cuatoi/web-agent-core`. See the [core API reference](https://github.com/cuatoi-dev/web-agent/blob/main/packages/web-agent-core/docs/api-reference.md). |
| `PreToolDecision` | type |  | Re-exported from `@cuatoi/web-agent-core`. See the [core API reference](https://github.com/cuatoi-dev/web-agent/blob/main/packages/web-agent-core/docs/api-reference.md). |
| `PreToolPayload` | type |  | Re-exported from `@cuatoi/web-agent-core`. See the [core API reference](https://github.com/cuatoi-dev/web-agent/blob/main/packages/web-agent-core/docs/api-reference.md). |
| `PreToolResult` | type |  | Re-exported from `@cuatoi/web-agent-core`. See the [core API reference](https://github.com/cuatoi-dev/web-agent/blob/main/packages/web-agent-core/docs/api-reference.md). |
| `ProviderCallOptions` | type |  | Re-exported from `@cuatoi/web-agent-core`. See the [core API reference](https://github.com/cuatoi-dev/web-agent/blob/main/packages/web-agent-core/docs/api-reference.md). |
| `ProviderFactory` | type |  | Re-exported from `@cuatoi/web-agent-core`. See the [core API reference](https://github.com/cuatoi-dev/web-agent/blob/main/packages/web-agent-core/docs/api-reference.md). |
| `ProviderFallbackNotice` | type |  | Re-exported from `@cuatoi/web-agent-core`. See the [core API reference](https://github.com/cuatoi-dev/web-agent/blob/main/packages/web-agent-core/docs/api-reference.md). |
| `ProviderOptions` | type |  | Re-exported from `@cuatoi/web-agent-core`. See the [core API reference](https://github.com/cuatoi-dev/web-agent/blob/main/packages/web-agent-core/docs/api-reference.md). |
| `providerRegistry` | constant |  | Re-exported from `@cuatoi/web-agent-core`. See the [core API reference](https://github.com/cuatoi-dev/web-agent/blob/main/packages/web-agent-core/docs/api-reference.md). |
| `ProviderResult` | type |  | Re-exported from `@cuatoi/web-agent-core`. See the [core API reference](https://github.com/cuatoi-dev/web-agent/blob/main/packages/web-agent-core/docs/api-reference.md). |
| `QueryResult` | type |  | Re-exported from `@cuatoi/web-agent-core`. See the [core API reference](https://github.com/cuatoi-dev/web-agent/blob/main/packages/web-agent-core/docs/api-reference.md). |
| `QueuedMessage` | type |  | Re-exported from `@cuatoi/web-agent-core`. See the [core API reference](https://github.com/cuatoi-dev/web-agent/blob/main/packages/web-agent-core/docs/api-reference.md). |
| `readAttachmentChips` | function | readAttachmentChips(meta: Record<string, unknown>): AttachmentChip[] | Re-exported from `@cuatoi/web-agent-core`. See the [core API reference](https://github.com/cuatoi-dev/web-agent/blob/main/packages/web-agent-core/docs/api-reference.md). |
| `RenderableBlock` | type |  | Re-exported from `@cuatoi/web-agent-core`. See the [core API reference](https://github.com/cuatoi-dev/web-agent/blob/main/packages/web-agent-core/docs/api-reference.md). |
| `RenderableBlockSchema` | constant |  | Re-exported from `@cuatoi/web-agent-core`. See the [core API reference](https://github.com/cuatoi-dev/web-agent/blob/main/packages/web-agent-core/docs/api-reference.md). |
| `RequiredToolProviderError` | class | class RequiredToolProviderError | Re-exported from `@cuatoi/web-agent-core`. See the [core API reference](https://github.com/cuatoi-dev/web-agent/blob/main/packages/web-agent-core/docs/api-reference.md). |
| `resolveModelLabel` | function | resolveModelLabel(models: ModelOption[], id: string): string | Re-exported from `@cuatoi/web-agent-core`. See the [core API reference](https://github.com/cuatoi-dev/web-agent/blob/main/packages/web-agent-core/docs/api-reference.md). |
| `resolveRelativeUrl` | function | resolveRelativeUrl(url: string, baseUrl?: string): string | Re-exported from `@cuatoi/web-agent-core`. See the [core API reference](https://github.com/cuatoi-dev/web-agent/blob/main/packages/web-agent-core/docs/api-reference.md). |
| `runCalc` | function | runCalc(input: Record<string, unknown>, ctx: ToolContext): ToolOutcome | Re-exported from `@cuatoi/web-agent-core`. See the [core API reference](https://github.com/cuatoi-dev/web-agent/blob/main/packages/web-agent-core/docs/api-reference.md). |
| `runCompaction` | function | runCompaction(cm: ContextManager, agent: { _client: { messages: { create(params: Record<string, unknown>, opts?: { signal?: AbortSignal; }): unknown; }; }; _model: LanguageModel; readonly modelId: string; setModel(id: string): void; buildCallOptions: (messages: ModelMessage[], overrides?: { maxOutputTokens?: number; abortSignal?: AbortSignal; }) => ProviderCallOptions; customToolDefs: CustomToolDef[]; callModel(opts: ProviderCallOptions): Promise<ProviderResult>; generate(opts: { messages: ModelMessage[]; abortSignal: AbortSignal; onStep?: () => void; }): Promise<{ text: string; response: { messages: ModelMessage[]; }; steps: { finishReason: "tool-calls" \| "stop"; usage: { inputTokens: number; outputTokens: number; cacheReadTokens?: number; cacheCreationTokens?: number; }; }[]; }>; }, cfg: AgentConfig, opts?: { summarize?: SummarizeFn; timeoutMs?: number; observer?: CompactionObserver; }): Promise<CompactionResult> | Re-exported from `@cuatoi/web-agent-core`. See the [core API reference](https://github.com/cuatoi-dev/web-agent/blob/main/packages/web-agent-core/docs/api-reference.md). |
| `runHooks` | function | runHooks<E extends HookEvent>(hooks: AgentHooks, event: E, payload: HookPayloads[E]): Promise<HookResults[E]> | Re-exported from `@cuatoi/web-agent-core`. See the [core API reference](https://github.com/cuatoi-dev/web-agent/blob/main/packages/web-agent-core/docs/api-reference.md). |
| `runQuery` | function | runQuery(rows: Record<string, unknown>[], schema: FieldSchema[], q: DataQuery): QueryResult | Re-exported from `@cuatoi/web-agent-core`. See the [core API reference](https://github.com/cuatoi-dev/web-agent/blob/main/packages/web-agent-core/docs/api-reference.md). |
| `runQueryData` | function | runQueryData(input: Record<string, unknown>, ctx: ToolContext): Promise<ToolOutcome> | Re-exported from `@cuatoi/web-agent-core`. See the [core API reference](https://github.com/cuatoi-dev/web-agent/blob/main/packages/web-agent-core/docs/api-reference.md). |
| `runTurn` | function | runTurn(agent: { _client: { messages: { create(params: Record<string, unknown>, opts?: { signal?: AbortSignal; }): unknown; }; }; _model: LanguageModel; readonly modelId: string; setModel(id: string): void; buildCallOptions: (messages: ModelMessage[], overrides?: { maxOutputTokens?: number; abortSignal?: AbortSignal; }) => ProviderCallOptions; customToolDefs: CustomToolDef[]; callModel(opts: ProviderCallOptions): Promise<ProviderResult>; generate(opts: { messages: ModelMessage[]; abortSignal: AbortSignal; onStep?: () => void; }): Promise<{ text: string; response: { messages: ModelMessage[]; }; steps: { finishReason: "tool-calls" \| "stop"; usage: { inputTokens: number; outputTokens: number; cacheReadTokens?: number; cacheCreationTokens?: number; }; }[]; }>; }, cm: ContextManager, ctx: ToolContext, userInput: string \| UserMessageInput, signal: AbortSignal, cfg: AgentConfig, onStep?: () => void): Promise<TurnResult> | Re-exported from `@cuatoi/web-agent-core`. See the [core API reference](https://github.com/cuatoi-dev/web-agent/blob/main/packages/web-agent-core/docs/api-reference.md). |
| `SAMPLE_FIELD_VALUES_DEF` | constant |  | Re-exported from `@cuatoi/web-agent-core`. See the [core API reference](https://github.com/cuatoi-dev/web-agent/blob/main/packages/web-agent-core/docs/api-reference.md). |
| `sampleGreetingTool` | constant |  | Re-exported from `@cuatoi/web-agent-core`. See the [core API reference](https://github.com/cuatoi-dev/web-agent/blob/main/packages/web-agent-core/docs/api-reference.md). |
| `sampleQuickReplyTool` | constant |  | Re-exported from `@cuatoi/web-agent-core`. See the [core API reference](https://github.com/cuatoi-dev/web-agent/blob/main/packages/web-agent-core/docs/api-reference.md). |
| `sanitizeName` | function | sanitizeName(name: string, fallback?: string): string | Re-exported from `@cuatoi/web-agent-core`. See the [core API reference](https://github.com/cuatoi-dev/web-agent/blob/main/packages/web-agent-core/docs/api-reference.md). |
| `SAVED_OUTPUT_TAG` | constant |  | Re-exported from `@cuatoi/web-agent-core`. See the [core API reference](https://github.com/cuatoi-dev/web-agent/blob/main/packages/web-agent-core/docs/api-reference.md). |
| `Scalar` | type |  | Re-exported from `@cuatoi/web-agent-core`. See the [core API reference](https://github.com/cuatoi-dev/web-agent/blob/main/packages/web-agent-core/docs/api-reference.md). |
| `ScheduleEntry` | type |  | Re-exported from `@cuatoi/web-agent-core`. See the [core API reference](https://github.com/cuatoi-dev/web-agent/blob/main/packages/web-agent-core/docs/api-reference.md). |
| `SchedulerDependencies` | type |  | Re-exported from `@cuatoi/web-agent-core`. See the [core API reference](https://github.com/cuatoi-dev/web-agent/blob/main/packages/web-agent-core/docs/api-reference.md). |
| `SchedulerRegistry` | type |  | Re-exported from `@cuatoi/web-agent-core`. See the [core API reference](https://github.com/cuatoi-dev/web-agent/blob/main/packages/web-agent-core/docs/api-reference.md). |
| `schedulerSkills` | function | schedulerSkills(): SkillDef[] | Re-exported from `@cuatoi/web-agent-core`. See the [core API reference](https://github.com/cuatoi-dev/web-agent/blob/main/packages/web-agent-core/docs/api-reference.md). |
| `schedulerTools` | function | schedulerTools(ctx?: ToolContext): CustomToolDef[] | Re-exported from `@cuatoi/web-agent-core`. See the [core API reference](https://github.com/cuatoi-dev/web-agent/blob/main/packages/web-agent-core/docs/api-reference.md). |
| `selectRequiredForWideSource` | function | selectRequiredForWideSource(source: string, columnCount: number, threshold: number, exampleFields: string[]): string | Re-exported from `@cuatoi/web-agent-core`. See the [core API reference](https://github.com/cuatoi-dev/web-agent/blob/main/packages/web-agent-core/docs/api-reference.md). |
| `serializeResult` | function | serializeResult(result: QueryResult, maxChars?: number): string | Re-exported from `@cuatoi/web-agent-core`. See the [core API reference](https://github.com/cuatoi-dev/web-agent/blob/main/packages/web-agent-core/docs/api-reference.md). |
| `SessionConfig` | type |  | Re-exported from `@cuatoi/web-agent-core`. See the [core API reference](https://github.com/cuatoi-dev/web-agent/blob/main/packages/web-agent-core/docs/api-reference.md). |
| `SessionEvent` | type |  | Re-exported from `@cuatoi/web-agent-core`. See the [core API reference](https://github.com/cuatoi-dev/web-agent/blob/main/packages/web-agent-core/docs/api-reference.md). |
| `SessionMessage` | type |  | Re-exported from `@cuatoi/web-agent-core`. See the [core API reference](https://github.com/cuatoi-dev/web-agent/blob/main/packages/web-agent-core/docs/api-reference.md). |
| `SessionMessagePart` | type |  | Re-exported from `@cuatoi/web-agent-core`. See the [core API reference](https://github.com/cuatoi-dev/web-agent/blob/main/packages/web-agent-core/docs/api-reference.md). |
| `SessionMeta` | type |  | Re-exported from `@cuatoi/web-agent-core`. See the [core API reference](https://github.com/cuatoi-dev/web-agent/blob/main/packages/web-agent-core/docs/api-reference.md). |
| `SessionRecordPage` | type |  | Re-exported from `@cuatoi/web-agent-core`. See the [core API reference](https://github.com/cuatoi-dev/web-agent/blob/main/packages/web-agent-core/docs/api-reference.md). |
| `SessionRecordRange` | type |  | Re-exported from `@cuatoi/web-agent-core`. See the [core API reference](https://github.com/cuatoi-dev/web-agent/blob/main/packages/web-agent-core/docs/api-reference.md). |
| `SessionStartPayload` | type |  | Re-exported from `@cuatoi/web-agent-core`. See the [core API reference](https://github.com/cuatoi-dev/web-agent/blob/main/packages/web-agent-core/docs/api-reference.md). |
| `SessionState` | type |  | Re-exported from `@cuatoi/web-agent-core`. See the [core API reference](https://github.com/cuatoi-dev/web-agent/blob/main/packages/web-agent-core/docs/api-reference.md). |
| `SessionStore` | type |  | Re-exported from `@cuatoi/web-agent-core`. See the [core API reference](https://github.com/cuatoi-dev/web-agent/blob/main/packages/web-agent-core/docs/api-reference.md). |
| `setMockScript` | function | setMockScript(s: MockScript): void | Re-exported from `@cuatoi/web-agent-core`. See the [core API reference](https://github.com/cuatoi-dev/web-agent/blob/main/packages/web-agent-core/docs/api-reference.md). |
| `SetScheduleInput` | type |  | Re-exported from `@cuatoi/web-agent-core`. See the [core API reference](https://github.com/cuatoi-dev/web-agent/blob/main/packages/web-agent-core/docs/api-reference.md). |
| `SkillDef` | type |  | Re-exported from `@cuatoi/web-agent-core`. See the [core API reference](https://github.com/cuatoi-dev/web-agent/blob/main/packages/web-agent-core/docs/api-reference.md). |
| `SkillRegistry` | type |  | Re-exported from `@cuatoi/web-agent-core`. See the [core API reference](https://github.com/cuatoi-dev/web-agent/blob/main/packages/web-agent-core/docs/api-reference.md). |
| `skillTools` | function | skillTools(ctx?: ToolContext): CustomToolDef[] | Re-exported from `@cuatoi/web-agent-core`. See the [core API reference](https://github.com/cuatoi-dev/web-agent/blob/main/packages/web-agent-core/docs/api-reference.md). |
| `SourceEntry` | type |  | Re-exported from `@cuatoi/web-agent-core`. See the [core API reference](https://github.com/cuatoi-dev/web-agent/blob/main/packages/web-agent-core/docs/api-reference.md). |
| `SourceInfo` | type |  | Re-exported from `@cuatoi/web-agent-core`. See the [core API reference](https://github.com/cuatoi-dev/web-agent/blob/main/packages/web-agent-core/docs/api-reference.md). |
| `SourceSummary` | type |  | Re-exported from `@cuatoi/web-agent-core`. See the [core API reference](https://github.com/cuatoi-dev/web-agent/blob/main/packages/web-agent-core/docs/api-reference.md). |
| `SPEED_PRESETS` | constant |  | Re-exported from `@cuatoi/web-agent-core`. See the [core API reference](https://github.com/cuatoi-dev/web-agent/blob/main/packages/web-agent-core/docs/api-reference.md). |
| `SpeedPreset` | type |  | Re-exported from `@cuatoi/web-agent-core`. See the [core API reference](https://github.com/cuatoi-dev/web-agent/blob/main/packages/web-agent-core/docs/api-reference.md). |
| `summariseInCachedConversation` | function | summariseInCachedConversation(cm: ContextManager, agent: { _client: { messages: { create(params: Record<string, unknown>, opts?: { signal?: AbortSignal; }): unknown; }; }; _model: LanguageModel; readonly modelId: string; setModel(id: string): void; buildCallOptions: (messages: ModelMessage[], overrides?: { maxOutputTokens?: number; abortSignal?: AbortSignal; }) => ProviderCallOptions; customToolDefs: CustomToolDef[]; callModel(opts: ProviderCallOptions): Promise<ProviderResult>; generate(opts: { messages: ModelMessage[]; abortSignal: AbortSignal; onStep?: () => void; }): Promise<{ text: string; response: { messages: ModelMessage[]; }; steps: { finishReason: "tool-calls" \| "stop"; usage: { inputTokens: number; outputTokens: number; cacheReadTokens?: number; cacheCreationTokens?: number; }; }[]; }>; }, cfg: AgentConfig, opts?: { signal?: AbortSignal; }): Promise<string> | Re-exported from `@cuatoi/web-agent-core`. See the [core API reference](https://github.com/cuatoi-dev/web-agent/blob/main/packages/web-agent-core/docs/api-reference.md). |
| `SummarizeFn` | type |  | Re-exported from `@cuatoi/web-agent-core`. See the [core API reference](https://github.com/cuatoi-dev/web-agent/blob/main/packages/web-agent-core/docs/api-reference.md). |
| `SystemPromptParts` | type |  | Re-exported from `@cuatoi/web-agent-core`. See the [core API reference](https://github.com/cuatoi-dev/web-agent/blob/main/packages/web-agent-core/docs/api-reference.md). |
| `timeTools` | function | timeTools(): CustomToolDef[] | Re-exported from `@cuatoi/web-agent-core`. See the [core API reference](https://github.com/cuatoi-dev/web-agent/blob/main/packages/web-agent-core/docs/api-reference.md). |
| `TodoControllerSeam` | type |  | Re-exported from `@cuatoi/web-agent-core`. See the [core API reference](https://github.com/cuatoi-dev/web-agent/blob/main/packages/web-agent-core/docs/api-reference.md). |
| `TodoItem` | type |  | Re-exported from `@cuatoi/web-agent-core`. See the [core API reference](https://github.com/cuatoi-dev/web-agent/blob/main/packages/web-agent-core/docs/api-reference.md). |
| `TodoStatus` | type |  | Re-exported from `@cuatoi/web-agent-core`. See the [core API reference](https://github.com/cuatoi-dev/web-agent/blob/main/packages/web-agent-core/docs/api-reference.md). |
| `TodoStore` | type |  | Re-exported from `@cuatoi/web-agent-core`. See the [core API reference](https://github.com/cuatoi-dev/web-agent/blob/main/packages/web-agent-core/docs/api-reference.md). |
| `todoTools` | function | todoTools(ctx?: ToolContext): CustomToolDef[] | Re-exported from `@cuatoi/web-agent-core`. See the [core API reference](https://github.com/cuatoi-dev/web-agent/blob/main/packages/web-agent-core/docs/api-reference.md). |
| `toHookArray` | function | toHookArray(entry: unknown): ((p: unknown) => unknown)[] | Re-exported from `@cuatoi/web-agent-core`. See the [core API reference](https://github.com/cuatoi-dev/web-agent/blob/main/packages/web-agent-core/docs/api-reference.md). |
| `TOOL_DEFS` | constant |  | Re-exported from `@cuatoi/web-agent-core`. See the [core API reference](https://github.com/cuatoi-dev/web-agent/blob/main/packages/web-agent-core/docs/api-reference.md). |
| `TOOL_IMAGE_LIMITS` | constant |  | Re-exported from `@cuatoi/web-agent-core`. See the [core API reference](https://github.com/cuatoi-dev/web-agent/blob/main/packages/web-agent-core/docs/api-reference.md). |
| `ToolContext` | type |  | Re-exported from `@cuatoi/web-agent-core`. See the [core API reference](https://github.com/cuatoi-dev/web-agent/blob/main/packages/web-agent-core/docs/api-reference.md). |
| `ToolDef` | type |  | Re-exported from `@cuatoi/web-agent-core`. See the [core API reference](https://github.com/cuatoi-dev/web-agent/blob/main/packages/web-agent-core/docs/api-reference.md). |
| `ToolImage` | type |  | Re-exported from `@cuatoi/web-agent-core`. See the [core API reference](https://github.com/cuatoi-dev/web-agent/blob/main/packages/web-agent-core/docs/api-reference.md). |
| `ToolInputSchema` | type |  | Re-exported from `@cuatoi/web-agent-core`. See the [core API reference](https://github.com/cuatoi-dev/web-agent/blob/main/packages/web-agent-core/docs/api-reference.md). |
| `ToolOutcome` | type |  | Re-exported from `@cuatoi/web-agent-core`. See the [core API reference](https://github.com/cuatoi-dev/web-agent/blob/main/packages/web-agent-core/docs/api-reference.md). |
| `ToolProvider` | type |  | Re-exported from `@cuatoi/web-agent-core`. See the [core API reference](https://github.com/cuatoi-dev/web-agent/blob/main/packages/web-agent-core/docs/api-reference.md). |
| `ToolProviderFailure` | type |  | Re-exported from `@cuatoi/web-agent-core`. See the [core API reference](https://github.com/cuatoi-dev/web-agent/blob/main/packages/web-agent-core/docs/api-reference.md). |
| `ToolRenderer` | type |  | Re-exported from `@cuatoi/web-agent-core`. See the [core API reference](https://github.com/cuatoi-dev/web-agent/blob/main/packages/web-agent-core/docs/api-reference.md). |
| `ToolSourceFailure` | type |  | Re-exported from `@cuatoi/web-agent-core`. See the [core API reference](https://github.com/cuatoi-dev/web-agent/blob/main/packages/web-agent-core/docs/api-reference.md). |
| `ToolStepPhraseInput` | type |  | Re-exported from `@cuatoi/web-agent-core`. See the [core API reference](https://github.com/cuatoi-dev/web-agent/blob/main/packages/web-agent-core/docs/api-reference.md). |
| `TurnEndPayload` | type |  | Re-exported from `@cuatoi/web-agent-core`. See the [core API reference](https://github.com/cuatoi-dev/web-agent/blob/main/packages/web-agent-core/docs/api-reference.md). |
| `TurnFlushRecord` | type |  | Re-exported from `@cuatoi/web-agent-core`. See the [core API reference](https://github.com/cuatoi-dev/web-agent/blob/main/packages/web-agent-core/docs/api-reference.md). |
| `TurnResult` | type |  | Re-exported from `@cuatoi/web-agent-core`. See the [core API reference](https://github.com/cuatoi-dev/web-agent/blob/main/packages/web-agent-core/docs/api-reference.md). |
| `UIBlock` | type |  | Re-exported from `@cuatoi/web-agent-core`. See the [core API reference](https://github.com/cuatoi-dev/web-agent/blob/main/packages/web-agent-core/docs/api-reference.md). |
| `UIBlockSchema` | constant |  | Re-exported from `@cuatoi/web-agent-core`. See the [core API reference](https://github.com/cuatoi-dev/web-agent/blob/main/packages/web-agent-core/docs/api-reference.md). |
| `UnsupportedField` | type |  | Re-exported from `@cuatoi/web-agent-core`. See the [core API reference](https://github.com/cuatoi-dev/web-agent/blob/main/packages/web-agent-core/docs/api-reference.md). |
| `UserMessageInput` | type |  | Re-exported from `@cuatoi/web-agent-core`. See the [core API reference](https://github.com/cuatoi-dev/web-agent/blob/main/packages/web-agent-core/docs/api-reference.md). |
| `UserPromptMerged` | type |  | Re-exported from `@cuatoi/web-agent-core`. See the [core API reference](https://github.com/cuatoi-dev/web-agent/blob/main/packages/web-agent-core/docs/api-reference.md). |
| `UserPromptPayload` | type |  | Re-exported from `@cuatoi/web-agent-core`. See the [core API reference](https://github.com/cuatoi-dev/web-agent/blob/main/packages/web-agent-core/docs/api-reference.md). |
| `UserPromptResult` | type |  | Re-exported from `@cuatoi/web-agent-core`. See the [core API reference](https://github.com/cuatoi-dev/web-agent/blob/main/packages/web-agent-core/docs/api-reference.md). |
| `validateDataQuery` | function | validateDataQuery(raw: unknown): Promise<{ ok: true; value: DataQuery; } \| { ok: false; message: string; }> | Re-exported from `@cuatoi/web-agent-core`. See the [core API reference](https://github.com/cuatoi-dev/web-agent/blob/main/packages/web-agent-core/docs/api-reference.md). |
| `validateRenderableBlock` | function | validateRenderableBlock(raw: unknown): Promise<{ ok: true; value: RenderableBlock; } \| { ok: false; message: string; }> | Re-exported from `@cuatoi/web-agent-core`. See the [core API reference](https://github.com/cuatoi-dev/web-agent/blob/main/packages/web-agent-core/docs/api-reference.md). |
| `validateUIBlock` | function | validateUIBlock(raw: unknown): Promise<{ ok: true; value: UIBlock; } \| { ok: false; message: string; }> | Re-exported from `@cuatoi/web-agent-core`. See the [core API reference](https://github.com/cuatoi-dev/web-agent/blob/main/packages/web-agent-core/docs/api-reference.md). |
| `waitTools` | function | waitTools(): CustomToolDef[] | Re-exported from `@cuatoi/web-agent-core`. See the [core API reference](https://github.com/cuatoi-dev/web-agent/blob/main/packages/web-agent-core/docs/api-reference.md). |
| `withRetry` | function | withRetry(cfg: AgentConfig): LanguageModelMiddleware | Re-exported from `@cuatoi/web-agent-core`. See the [core API reference](https://github.com/cuatoi-dev/web-agent/blob/main/packages/web-agent-core/docs/api-reference.md). |
| `wrapProvider` | function | wrapProvider(model: LanguageModel, middleware: LanguageModelMiddleware \| LanguageModelMiddleware[]): LanguageModel | Re-exported from `@cuatoi/web-agent-core`. See the [core API reference](https://github.com/cuatoi-dev/web-agent/blob/main/packages/web-agent-core/docs/api-reference.md). |
| `Zod4SchemaLike` | type |  | Re-exported from `@cuatoi/web-agent-core`. See the [core API reference](https://github.com/cuatoi-dev/web-agent/blob/main/packages/web-agent-core/docs/api-reference.md). |

## The `./themes` entry

| Export | Kind | Signature | What it does |
|---|---|---|---|
| `applyTheme` | function | applyTheme(el: Element, id: string): boolean | Applies a registered theme: sets `data-theme` and `data-theme-base` on the element and injects the theme's stylesheet once. Returns `false` for an unknown id. |
| `defaultTheme` | function | defaultTheme(scheme: ThemeScheme): string | Returns the built-in theme id for a colour scheme: `wa2-dark` for dark, `wa2-light` for light. |
| `getTheme` | function | getTheme(id: string): Theme | Returns one registered theme by id, or `undefined`. |
| `listThemes` | function | listThemes(): Theme[] | Returns every registered theme, in registration order. |
| `registerTheme` | function | registerTheme(t: Theme): Theme | Adds a theme to the registry. Throws on an invalid id, a duplicate id, an invalid scheme or an unknown `base`. |
| `Theme` | type |  | One registered theme. |
| `ThemeScheme` | type |  | A theme's colour scheme. |

## The `./embed/*` entry

| Export | Kind | Signature | What it does |
|---|---|---|---|
| `BUBBLE_SHADOW_HTML` | constant |  | The bubble's shadow-root HTML: its style block, launcher, Stop button and panel container. |
| `WebAgentBubble` | class | class WebAgentBubble | The `<web-agent-bubble>` custom element: the floating launcher and its panel container. See [Embedding & integration](./embedding.md). |

## The `./ui/*` entry

| Export | Kind | Signature | What it does |
|---|---|---|---|
| `Component` | class | class Component | Minimal base class for the package's custom elements: `template()`, `requestUpdate()` and `updateComplete`. |
| `ICON_SVGS` | constant |  | The default icon set: icon name to inline SVG markup. |
| `iconNode` | function | iconNode(name: string): Element | Returns the icon node the default `<wa-*>` elements draw. |
| `REGISTRY_STYLES` | constant |  | Rules for the primitives the default registry builds (`ui/registry.ts`). |
| `defineUiElements` | function | defineUiElements(): void | Registers the default UI elements. |
| `styles` | constant |  | The package's base `wa-*` stylesheet text: panel-root and composer layout rules. |
| `html` | constant |  | Interprets a template literal as an HTML template that can efficiently render to and update a container. |
| `live` | constant |  | Checks binding values against live DOM values, instead of previously bound values, when determining whether to update the value. |
| `nothing` | constant |  | A sentinel value that signals a ChildPart to fully clear its content. |
| `render` | constant |  | Renders a value, usually a lit-html TemplateResult, to the container. |
| `repeat` | constant |  | A directive that repeats a series of values (usually `TemplateResults`) generated from an iterable, and updates those items efficiently when the iterable changes based on user-provided `keys` associated with each item. |
| `svg` | constant |  | Interprets a template literal as an SVG fragment that can efficiently render to and update a container. |
| `unsafeHTML` | constant |  | Renders the result as HTML, rather than text. |
| `WaButtonVariant` | type |  | `<wa-button>` visual variant. |
| `WaCheckedChangeDetail` | type |  | `detail` of `<wa-checkbox>`'s `checked-change` event. |
| `WaElementEntry` | type |  | A tag name and the class a registry registers under it. |
| `WaMenuItem` | type |  | One `<wa-menu>` entry. |
| `WaSelectDetail` | type |  | `detail` of `<wa-menu>`'s `select` event. |
| `WaValueInputDetail` | type |  | `detail` of `value-input` from `<wa-text-input>` and `<wa-text-area>`. |
| `WaElement` | class | class WaElement | Base for default UI elements. |
| `DEFAULT_ELEMENTS` | constant |  | Every tag of the default registry. |
| `WaButton` | class | class WaButton | The default `<wa-button>`: a plain `<button>` with Beer CSS classes. |
| `WaCheckbox` | class | class WaCheckbox | The default `<wa-checkbox>`: a `<label>` with a native checkbox and a text span. |
| `WaIcon` | class | class WaIcon | The default `<wa-icon>`: a `<span>` holding the inline SVG for `name`. |
| `WaIconButton` | class | class WaIconButton | The default `<wa-icon-button>`: a plain `<button>` that draws the icon SVG. |
| `WaProgress` | class | class WaProgress | The default `<wa-progress>`: a `<progress>` element. |
| `WaWorkingDots` | class | class WaWorkingDots | The default `<wa-working-dots>`: the three-dot working indicator. |
| `WaMenu` | class | class WaMenu | The default `<wa-menu>`: a `<div role="menu">` with hand-rolled positioning, Escape and outside-click handling. |
| `WaTextArea` | class | class WaTextArea | The default `<wa-text-area>`: a `<textarea>` that grows with its content up to half the panel height. |
| `WaTextInput` | class | class WaTextInput | The default `<wa-text-input>`: a plain `<input>`. |

## The `./ui-blocks/*` entry

| Export | Kind | Signature | What it does |
|---|---|---|---|
| `renderBlocks` | function | renderBlocks(blocks: RenderableBlock[], opts?: { registry?: BlockRendererRegistry; disabled?: boolean; dataSource?: DataSourceProvider; }): Node[] | Renders each block to a DOM node through a renderer registry. |
| `renderBlocksToElement` | function | renderBlocksToElement(container: HTMLElement, blocks: RenderableBlock[], opts?: { registry?: BlockRendererRegistry; disabled?: boolean; dataSource?: DataSourceProvider; }): void | Renders blocks into a container, replacing its children. |
| `AgentButtonsBlock` | class | class AgentButtonsBlock | The `<agent-buttons-block>` element: renders a buttons block and sends the picked option's prompt. |
| `createBlockContainer` | function | createBlockContainer(): HTMLDivElement | The fallback container for a block type with no registered renderer. |
| `createButtonsBlock` | function | createButtonsBlock(block: ButtonsBlock, disabled: boolean): AgentButtonsBlock | An `<agent-buttons-block>` for a `buttons` block, with its block and disabled state. |
| `createFormBlock` | function | createFormBlock(block: FormBlock, disabled: boolean): AgentFormBlock | An `<agent-form-block>` for a `form` block, with its block and disabled state. |
| `AgentFormBlock` | class | class AgentFormBlock | The `<agent-form-block>` element: renders a form block and submits its values. |
| `FormBlockWithSubmission` | type |  | `FormBlock` extended with a lit-side marker for the values it was last submitted with. |
| `generativeUiRenderer` | constant |  | The `BlockRenderer` for `form` and `buttons` blocks. |
| `BlockRenderer` | type |  | One block renderer: the block types it handles, the render function and an optional prompt snippet. |
| `BlockRendererRegistry` | class | class BlockRendererRegistry | Maps a block type to its renderer and renders blocks; a block type with no renderer gets a fallback container. |
| `RenderCtx` | type |  | What a renderer gets besides the block: `disabled` and `dataSource`. |

## The `./chat-ui/*` entry

| Export | Kind | Signature | What it does |
|---|---|---|---|
| `agentCursor` | constant |  | The page's cursor overlay instance: a proxy that creates the real overlay on first use. |
| `AgentCursor` | type |  | The public shape of the agent cursor overlay owned by `agent-cursor.ts`. |
| `getAgentCursor` | function | getAgentCursor(): AgentCursor | Returns the cursor overlay, creating it on first call. |
| `PANEL_COMPOSER_CSS` | constant |  | The composer's own rules: the input area, the slash menu and the queued-message list. |
| `ChatPanelComposer` | class | class ChatPanelComposer | The composer: the "/" command menu, the key handling that drives it, the send path and the queued-message list. |
| `ChatPanelElements` | class | class ChatPanelElements | The panel-level plumbing every render depends on: the registry stylesheet and the slash menu (both plain elements, kept across renders), plus the attachment-provider and composer state that keeps the template-bound `<wa-*>` widgets correct. |
| `ChatPanelFields` | class | class ChatPanelFields | Every instance field of `AgentChatPanel`, moved verbatim out of chat-panel.ts and kept in its original declaration order, so field initialisers still run in exactly the order they used to. |
| `ChatPanelHistory` | class | class ChatPanelHistory | The session-history dropdown: its open/close lifecycle, the panel element it builds imperatively, and the row actions. |
| `ChatPanelNotices` | class | class ChatPanelNotices | Notice rendering: the one `.wa-notice` element and the tool-source slot. |
| `ChatPanelProps` | class | class ChatPanelProps | The panel's host-facing configuration properties. |
| `PANEL_SCREENS_CSS` | constant |  | The title-edit row, the history rows, the notices, the queued-message list, and the Settings and Debug screens. |
| `ChatPanelScreens` | class | class ChatPanelScreens | The two full-panel screens reached from the header kebab — Settings and Debug — and the inline title editor. |
| `ChatPanelSession` | class | class ChatPanelSession | Everything that owns the live `AgentSession`: building its config, reacting to its state and events, the session CRUD calls and the host-driven header API. |
| `PANEL_SHELL_CSS` | constant |  | The panel shell, the header, the message list and the jump button. |
| `ChatPanelState` | class | class ChatPanelState | The session-state facing surface of the panel: the retry marker, the demo/gallery-only setters and the read-through accessors over `SessionState`. |
| `ChatPanelSuggestions` | class | class ChatPanelSuggestions | The empty-session prompt suggestions: which buttons show, the click that sends one, and the template block. |
| `ChatPanelWindow` | class | class ChatPanelWindow | The scroll pin and the failed-turn slot — everything that decides which slice of the transcript is on screen. |
| `AgentChatPanel` | class | class AgentChatPanel | The `<agent-chat-panel>` custom element: the chat panel. See [Embedding & integration](./embedding.md). |
| `formatSessionLabel` | function | formatSessionLabel(meta: { title: string; createdAt: number; }): string | Display label for a session row. |
| `formatTimestamp` | function | formatTimestamp(ms: number): string | Compact locale timestamp for the session row subtitle (updatedAt). |
| `HostStore` | type |  | The host's state container. |
| `PanelAppContext` | type |  | Host-supplied application context, forwarded to core's system prompt. |
| `ConfirmScrimDetail` | type |  | Detail shown by the confirm scrim. |
| `createConfirmScrim` | function | createConfirmScrim(panelEl: HTMLElement): (detail: ConfirmScrimDetail) => Promise<boolean> | Builds the confirm overlay for an "ask"-tier tool call, mounted inside the panel element, and resolves to the user's answer. |
| `AgentContextGauge` | class | class AgentContextGauge | The `<agent-context-gauge>` element: a ring that fills as the conversation uses the context window. See [Built-in chat panel features](./chat-panel-features.md). |
| `CONTEXT_GAUGE_CSS` | constant |  | The gauge's own rules. |
| `ActionCueFn` | type |  | Await-able hook fired before a synthetic DOM action. |
| `createActionCue` | function | createActionCue(deps: CueActionDeps): ActionCueFn | Builds the action-cue function that cues the cursor before a synthetic DOM action. |
| `CueActionDeps` | type |  | What `createActionCue` needs from the panel that owns the cursor. |
| `sanitize` | function | sanitize(text: string): string | Parses markdown with `marked` and sanitizes the HTML with `DOMPurify`, with a small cache. |
| `sanitizeToolHtml` | function | sanitizeToolHtml(input: string): string | Sanitize a custom tool renderer's SIMPLE-HTML output. |
| `messageViewStyles` | constant |  | The `<style>` block for `<agent-message-view>`. |
| `AgentMessageView` | class | class AgentMessageView | The `<agent-message-view>` element: one message and its tool step rows. |
| `suggestionText` | function | suggestionText(item: ChatSuggestion): string | The text a suggestion click sends: the trimmed prompt when it is non-blank, otherwise the trimmed label. |
| `visibleSuggestions` | function | visibleSuggestions(list: ChatSuggestion[], state: { hasMessages: boolean; running: boolean; }): ChatSuggestion[] | The suggestion buttons an empty session shows: the first 3 entries whose `label` is a non-blank string, or none when the session has messages or a turn is running. |
| `sameValue` | function | sameValue(a: unknown, b: unknown): boolean | True when `a` and `b` are the same value for a panel property. |
| `AgentScheduleClock` | class | class AgentScheduleClock | The `<agent-schedule-clock>` element: the pending schedule and reminder badge. |
| `SCHEDULE_CLOCK_CSS` | constant |  | The clock's own rules. |
| `scheduleSummary` | function | scheduleSummary(schedules: number, reminders: number): string | Builds the schedule clock's tooltip and accessible name, for example `2 schedules, 1 reminder. Use /schedule-list to see or cancel them.`. |
| `aliasHintFor` | function | aliasHintFor(entry: CommandEntry): string | The `or /clear` hint: every name that resolves to this entry except the one the row already shows. |
| `filterCommandEntries` | function | filterCommandEntries(entries: CommandEntry[], query: string): CommandEntry[] | Filters the slash-command entries for the text after `/` and keeps only the best-matching rank. |
| `renderSlashMenu` | function | renderSlashMenu(container: HTMLElement, model: SlashMenuModel): void | Rebuild `container`'s children for the current model. |
| `SLASH_ICON_ACTION` | constant |  | The two row glyphs, inlined as SVG. |
| `SLASH_ICON_SKILL` | constant |  | The page glyph for a skill row in the slash menu. |
| `SlashMenuModel` | type |  | What `renderSlashMenu` draws. |
| `AgentTodoIndicator` | class | class AgentTodoIndicator | The `<agent-todo-indicator>` element: the not-done todo count and its hover list. |
| `TODO_INDICATOR_CSS` | constant |  | The indicator's own rules. |
| `baseToolStepPhrase` | function | baseToolStepPhrase(entry: AuditEntry, agentShortName?: string, toolPhrases?: Map<string, ToolPhraseDef>): string | Friendly, host-facing phrase for one tool-step audit entry. |
| `compactionPhrase` | function | compactionPhrase(agentShortName: string, status: CompactionRowStatus): string | Friendly, host-facing phrase for the permanent compaction transcript row. |
| `describeThing` | function | describeThing(desc: string): string | Turns a `DomAdapter.describeElement()` result such as `button "Save"` into `the button "Save"`. |
| `toolStepPhrase` | function | toolStepPhrase(entry: AuditEntry, agentShortName?: string, toolPhrases?: Map<string, ToolPhraseDef>): string | Builds the step-row phrase for one tool call, appending the saved-output path when there is one. |
| `ChatSuggestion` | type |  | One prompt-suggestion button shown on an empty chat session. |
| `DemoWindowState` | type |  | Demo/gallery-only: the message-window state a scripted gallery tile needs, so `gallery.html` can render the message-window states as static tiles with no live session. |
| `DisableableControl` | type |  | A registry-produced control the panel enables and disables. |
| `MessagePart` | type |  | An ordered, renderable piece of an assistant message. |
| `PanelMenuItemDef` | type |  | One panel menu entry and the action it runs. |
| `PanelScreen` | type |  | A host or feature package screen plugged into `<agent-chat-panel>`. |
| `PanelScreenContext` | type |  | Context passed to a panel screen's render function. |
| `PhraseBuilder` | type |  | Turns one audit entry into the human phrase shown on a tool step row. |
| `SendOutcome` | type |  | What `AgentChatPanel.send()` actually did with the input, so a host outside the panel can report the truth instead of assuming a message was posted. |
| `ToolPhraseDef` | type |  | What the thread reads off `session.availableTools()` to render a tool's own step line. |
