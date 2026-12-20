---
title: Moving from core
---

# Moving from core

`@cuatoi/web-agent-core` used to ship these seven tools itself. Core now
ships only their **schemas**, in `TOOL_DEFS`
([definitions.ts](https://github.com/cuatoi-dev/web-agent/blob/main/packages/web-agent-core/src/tools/definitions.ts)) in the
`@cuatoi/web-agent-core` package. The executors live in this package.
`html-to-image` and `jsonpath-plus` moved into this package
(`@cuatoi/web-agent-dom`'s `package.json` `dependencies`); core no longer
depends on them.

## What a host upgrading from an older core must add

1. `pnpm add @cuatoi/web-agent-dom`.
2. Pass `...domTools({ … })` on `SessionConfig.toolProviders` — the tools are
   no longer in core's `defaultTools()`.
3. Pass `getState` if you want `query_state` to see your store. Core no
   longer holds a `stateAdapter` of its own.
4. Pass `actionCue` / `typingPaceMs` if you want the cursor and typing
   animation. The host owns that wiring now.
5. Pass `confirmInteraction` to keep the `"ask"`-tier confirm dialog. The
   core-side hook that used to do this is gone.

## What is gone from core

- `ToolContext.domAdapter` and `ToolContext.stateAdapter` — removed with no
  replacement slot (verified absent from `ToolContext` in
  [tool-hooks.types.ts](https://github.com/cuatoi-dev/web-agent/blob/main/packages/web-agent-core/src/tool-hooks.types.ts)).
- The `"pointed"` `MessagePart` variant — verified absent from both
  `@cuatoi/web-agent-core` and `@cuatoi/web-agent-lit`.
- The state-shape line the system prompt used to add. `query_state`'s
  state-shape summary now rides in its own `promptSnippet` instead
  (`stateAdapter.describeShape()` folded in by `domTools()`).

## What replaced lit's old picker

`@cuatoi/web-agent-lit`'s `PointerController` was deleted.
`pickerAttachmentProvider` (this package) is the only picker now. The
replacement is less capable: no numbered chips, no "keep pinned after send",
and no detached-pin handling.
