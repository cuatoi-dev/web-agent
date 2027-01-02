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
| `WaSlider` | class | class WaSlider | The default `<wa-slider>`: a vertical `<input type="range">` that fires `value-input` and `value-change`. |
| `WaSliderDetail` | type |  | `detail` of `<wa-slider>`'s `value-input` and `value-change` events. |
| `WaSliderLike` | type |  | The part of `<wa-slider>` a range column uses. |
| `WaRangeSpec` | type |  | What a menu's range column shows. |
| `WaRangeColumn` | type |  | The column element a range menu shows. |
| `defineSliderElement` | function | defineSliderElement(): void | Defines `<wa-slider>` unless the page defined it first. |
| `createRangeColumn` | function | createRangeColumn(): WaRangeColumn | Builds the range column once. |
| `syncRangeColumn` | function | syncRangeColumn(col: WaRangeColumn, spec: WaRangeSpec): void | Writes the spec into the column. |
| `wireRangeColumn` | function | wireRangeColumn(col: WaRangeColumn, fire: (type: string, detail: { value: number; }) => void): void | Re-fires the slider's events on the menu. |
| `WebAgentBubble` | class | class WebAgentBubble | The `<web-agent-bubble>` custom element: the floating launcher and its panel container. See [Embedding & integration](./embedding.md). |

## The package entry (`.`) — re-exports from core

Every name below is re-exported from `@cuatoi/web-agent-core`. See the [core API reference](https://github.com/cuatoi-dev/web-agent/blob/main/packages/web-agent-core/docs/api-reference.md).

| Export | Kind |
|---|---|
| `AgentConfig` | type |
| `AgentHooks` | type |
| `AgentSession` | type |
| `Aggregation` | type |
| `AppContext` | type |
| `assertImagePayload` | function |
| `assertNoTopLevelSortOrSelect` | function |
| `ATTACHMENT_CHIPS_KEY` | constant |
| `AttachmentChip` | type |
| `attachmentChipsMeta` | function |
| `AttachmentProvider` | type |
| `AttachmentProviderView` | type |
| `AuditEntry` | type |
| `AvailableTool` | type |
| `buildSystemPrompt` | function |
| `buildSystemPromptParts` | function |
| `buildTools` | function |
| `ButtonsBlock` | type |
| `ButtonsBlockSchema` | constant |
| `buttonToMessage` | function |
| `calcInputSchema` | constant |
| `calcTool` | constant |
| `calculationSkill` | constant |
| `CommandEntry` | type |
| `CompactionError` | class |
| `CompactionObserver` | type |
| `CompactionOutcome` | type |
| `CompactionRequestOutcome` | type |
| `CompactionResult` | type |
| `CompactionRowStatus` | type |
| `ContextRange` | type |
| `CompactionStats` | type |
| `compactionTools` | function |
| `ComposerApi` | type |
| `Condition` | type |
| `ConfirmInteractionDetail` | type |
| `ContextConfig` | type |
| `ContextManager` | class |
| `coreSkills` | function |
| `createAgentSession` | function |
| `createAnthropicLanguageModel` | function |
| `createDataSourceProvider` | function |
| `createFallbackProviderFactory` | function |
| `createGeminiLanguageModel` | function |
| `createMockProvider` | function |
| `createOpenAILanguageModel` | function |
| `createPageAgent` | function |
| `createScheduler` | function |
| `createTodoStore` | function |
| `CueKind` | type |
| `CuesConfig` | type |
| `CustomToolDef` | type |
| `DataQuery` | type |
| `DataQuerySchema` | constant |
| `DataSourceProvider` | type |
| `dataTools` | function |
| `DEFAULT_CONFIG` | constant |
| `DEFAULT_WIDE_SOURCE_FIELD_THRESHOLD` | constant |
| `defaultBaseURLFor` | function |
| `defaultTools` | function |
| `Dimension` | type |
| `downscaleToolImage` | function |
| `ECHO_SCRIPT` | constant |
| `ErrorCardBlock` | type |
| `FallbackChainEntry` | type |
| `FieldAllowEntry` | type |
| `FieldDetailsQuery` | type |
| `FieldDetailsResult` | type |
| `FieldSampleQuery` | type |
| `FieldSampleResult` | type |
| `FieldSchema` | type |
| `FieldType` | type |
| `FilterExpr` | type |
| `FORM_FIELD_DEFS` | constant |
| `formatHumanDuration` | function |
| `formatHumanEvery` | function |
| `formatMs` | function |
| `FormBlock` | type |
| `FormBlockSchema` | constant |
| `FormField` | type |
| `FormFieldSchema` | constant |
| `formSubmitToMessage` | function |
| `GenerationConfig` | type |
| `genuiTools` | function |
| `GET_FIELD_DETAILS_DEF` | constant |
| `hasImagePayload` | function |
| `HIDDEN_PROMPT_TEXT_KEY` | constant |
| `HookEntry` | type |
| `HookEvent` | type |
| `HookHandler` | type |
| `HookPayloads` | type |
| `HookResults` | type |
| `IdbSessionStore` | class |
| `ImageAttachment` | type |
| `imageAttachmentProvider` | function |
| `ImageAttachmentProviderOptions` | type |
| `ImageConfig` | type |
| `ImageLimits` | type |
| `imageReachesModel` | function |
| `isInteractive` | function |
| `JournalEntry` | type |
| `JsonSchemaObject` | type |
| `LanguageModel` | type |
| `LanguageModelMiddleware` | type |
| `loadToolProviders` | function |
| `LoadToolProvidersResult` | type |
| `LocalStorageSkillRegistry` | class |
| `MAX_CALC_EXPRESSION_LENGTH` | constant |
| `MAX_CALC_OUTPUT_LENGTH` | constant |
| `MAX_CALC_TIMEOUT_MS` | constant |
| `Measure` | type |
| `MeasureOp` | type |
| `mediaTypeOf` | function |
| `mergePromptMeta` | function |
| `MockResponse` | type |
| `MockScript` | type |
| `ModelOption` | type |
| `modelSupportsVision` | function |
| `PageAgent` | type |
| `parseEvery` | function |
| `parseSavedOutput` | function |
| `parseSlashInput` | function |
| `PendingCounts` | type |
| `PluginBlock` | type |
| `PluginBlockSchema` | constant |
| `PostCompactPayload` | type |
| `PostToolPayload` | type |
| `PostToolResult` | type |
| `PreCompactPayload` | type |
| `PreCompactResult` | type |
| `PreToolDecision` | type |
| `PreToolPayload` | type |
| `PreToolResult` | type |
| `ProviderCallOptions` | type |
| `ProviderFactory` | type |
| `ProviderFallbackNotice` | type |
| `ProviderOptions` | type |
| `providerRegistry` | constant |
| `ProviderResult` | type |
| `QueryResult` | type |
| `QueuedMessage` | type |
| `readAttachmentChips` | function |
| `readHiddenPromptText` | function |
| `RenderableBlock` | type |
| `RenderableBlockSchema` | constant |
| `RequiredToolProviderError` | class |
| `resolveModelLabel` | function |
| `resolveRelativeUrl` | function |
| `runCalc` | function |
| `runCompaction` | function |
| `runHooks` | function |
| `runQuery` | function |
| `runQueryData` | function |
| `runTurn` | function |
| `SAMPLE_FIELD_VALUES_DEF` | constant |
| `sampleGreetingTool` | constant |
| `sampleQuickReplyTool` | constant |
| `sanitizeName` | function |
| `SAVED_OUTPUT_TAG` | constant |
| `Scalar` | type |
| `ScheduleEntry` | type |
| `SchedulerDependencies` | type |
| `SchedulerRegistry` | type |
| `schedulerSkills` | function |
| `schedulerTools` | function |
| `selectRequiredForWideSource` | function |
| `serializeResult` | function |
| `SessionConfig` | type |
| `SessionEvent` | type |
| `SessionMessage` | type |
| `SessionMessagePart` | type |
| `SessionMeta` | type |
| `SessionPreferences` | type |
| `SessionRecordPage` | type |
| `SessionRecordRange` | type |
| `SessionStartPayload` | type |
| `SessionState` | type |
| `SessionStore` | type |
| `setMockScript` | function |
| `SetScheduleInput` | type |
| `SkillDef` | type |
| `SkillRegistry` | type |
| `skillTools` | function |
| `SourceEntry` | type |
| `SourceInfo` | type |
| `SourceSummary` | type |
| `SPEED_PRESETS` | constant |
| `SpeedPreset` | type |
| `stripHiddenPromptText` | function |
| `summariseInCachedConversation` | function |
| `SummarizeFn` | type |
| `SystemPromptParts` | type |
| `timeTools` | function |
| `TodoControllerSeam` | type |
| `TodoItem` | type |
| `TodoStatus` | type |
| `TodoStore` | type |
| `todoTools` | function |
| `toHookArray` | function |
| `TOOL_ABORTED_TEXT` | constant |
| `TOOL_DEFS` | constant |
| `TOOL_IMAGE_LIMITS` | constant |
| `ToolCallStatus` | type |
| `ToolContext` | type |
| `ToolDef` | type |
| `ToolImage` | type |
| `ToolInProgressPhraseInput` | type |
| `ToolInputSchema` | type |
| `ToolOutcome` | type |
| `ToolProvider` | type |
| `ToolProviderFailure` | type |
| `ToolRenderer` | type |
| `ToolSourceFailure` | type |
| `ToolStepPhraseInput` | type |
| `TurnEndPayload` | type |
| `TurnFlushRecord` | type |
| `TurnResult` | type |
| `UIBlock` | type |
| `UIBlockSchema` | constant |
| `UnsupportedField` | type |
| `UserMessageInput` | type |
| `UserPromptMerged` | type |
| `UserPromptPayload` | type |
| `UserPromptResult` | type |
| `validateDataQuery` | function |
| `validateRenderableBlock` | function |
| `validateUIBlock` | function |
| `waitTools` | function |
| `withRetry` | function |
| `wrapProvider` | function |
| `Zod4SchemaLike` | type |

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
| `nothing` | constant |  | A sentinel value that signals a ChildPart to fully clear its content. |
| `render` | constant |  | Renders a value, usually a lit-html TemplateResult, to the container. |
| `svg` | constant |  | Interprets a template literal as an SVG fragment that can efficiently render to and update a container. |
| `WaButtonVariant` | type |  | `<wa-button>` visual variant. |
| `WaCheckedChangeDetail` | type |  | `detail` of `<wa-checkbox>`'s `checked-change` event. |
| `WaElementEntry` | type |  | A tag name and the class a registry registers under it. |
| `WaMenuItem` | type |  | One `<wa-menu>` entry. |
| `WaSelectDetail` | type |  | `detail` of `<wa-menu>`'s `select` event. |
| `WaValueInputDetail` | type |  | `detail` of `value-input` from `<wa-text-input>` and `<wa-text-area>`. |
| `WaSlider` | class | class WaSlider | The default `<wa-slider>`: a vertical `<input type="range">` that fires `value-input` and `value-change`. |
| `WaSliderDetail` | type |  | `detail` of `<wa-slider>`'s `value-input` and `value-change` events. |
| `WaSliderLike` | type |  | The part of `<wa-slider>` a range column uses. |
| `WaRangeSpec` | type |  | What a menu's range column shows. |
| `WaRangeColumn` | type |  | The column element a range menu shows. |
| `defineSliderElement` | function | defineSliderElement(): void | Defines `<wa-slider>` unless the page defined it first. |
| `createRangeColumn` | function | createRangeColumn(): WaRangeColumn | Builds the range column once. |
| `syncRangeColumn` | function | syncRangeColumn(col: WaRangeColumn, spec: WaRangeSpec): void | Writes the spec into the column. |
| `wireRangeColumn` | function | wireRangeColumn(col: WaRangeColumn, fire: (type: string, detail: { value: number; }) => void): void | Re-fires the slider's events on the menu. |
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
| `ChatPanelContextMenu` | class | class ChatPanelContextMenu | The context menu of composer buttons: opens on right-click, Menu key, Shift+F10, a 500 ms long press, or a 300 ms rest of the mouse on a button with a range, using the shared `<wa-menu>`. The wheel over the button or the menu changes the range. |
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
| `roleRow` | function | roleRow(role: string, row: unknown): unknown | Wraps one message row in a template for its role, so a row whose role changes is built again instead of reused. |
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
| `visibleSuggestions` | function | visibleSuggestions(list: ChatSuggestion[], state: { hasMessages: boolean; running: boolean; composerEmpty?: boolean; providerBusy?: boolean; }): ChatSuggestion[] | The suggestion buttons an empty session shows: the first 3 entries whose `label` is a non-blank string, or none when the session has messages, a turn is running, the input box holds text or a provider is busy. |
| `slotShowsContent` | function | slotShowsContent(root: HTMLElement \| null \| undefined): boolean | True when an attachment provider's slot root has `data-attachment-slot` and shows something, by the same test the composer uses to hide an empty slot. |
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
| `isStoppedToolCall` | function | isStoppedToolCall(entry: AuditEntry, status?: ToolCallStatus): boolean | Returns `true` when a non-live tool call ended because the turn was aborted (`failed === true` and `outcomeSummary === TOOL_ABORTED_TEXT`). |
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
