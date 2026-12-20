---
title: Getting started with the DOM package
---

# Getting started with `@cuatoi/web-agent-dom`

```bash
npm install @cuatoi/web-agent-core @cuatoi/web-agent-dom
# or
pnpm add @cuatoi/web-agent-core @cuatoi/web-agent-dom
```

The package depends on `@cuatoi/web-agent-core` (`package.json`
`dependencies`) and imports `TOOL_DEFS` and `downscaleToolImage` from it
(`src/tool-provider.ts`, `src/adapters/screenshot.ts`). Install core
alongside it.

## What you get

`domTools(options?)` returns a single `ToolProvider` (`src/tool-provider.ts`,
`domTools`) whose `load()` resolves to these tools, in this order:

1. `snapshot_page`
2. `query_state`
3. `click`
4. `fill`
5. `select_option`
6. `wait_for`
7. `see` — included **unless** `options.images` is `false`

It also registers `pickerAttachmentProvider(...)` as an `attachmentProvider`,
**unconditionally**, independent of `images` — see
[Point at elements](./picker.md).

Two of those tools limit how long their results stay in the conversation.
`snapshot_page` declares `ttl: 1, uttl: 2` and `query_state` declares
`ttl: 3, uttl: 2` (`src/tool-provider.ts`), so an old
snapshot or query result is replaced automatically once a newer one for the same
arguments arrives, or once it is more than two user turns old. The other five
tools keep every result. See [Result lifetime](./tools.md) for the numbers and
what each one counts.

## Wiring into a host

A host passes `domTools(...)` in its `toolProviders` array, so it composes
with the MCP and OpenAPI providers. It also spreads `domSkills()` next to
`coreSkills()` in its `skills` array.

```ts
panel.toolProviders = [
  ...(domAccess
    ? domTools({
        getState: () => store.getState(),
        actionCue: createActionCue({ getCursor: () => getAgentCursor(), speed: () => CUE_SPEED }),
        typingPaceMs: SPEED_PRESETS[CUE_SPEED].msPerWord,
        confirmInteraction: target ? target.confirmInteraction.bind(target) : undefined,
      })
    : []),
  // …mcp and openapi providers…
];
panel.skills = [
  ...coreSkills(),
  ...chartingSkills(),
  ...(domAccess ? domSkills() : []),
  /* …host skills… */
];
```

```ts
// No store and no images: `images: false` drops the `see` tool.
bubble.toolProviders = domTools({
  images: false,                 // matches imageInput: false — no `see`
  actionCue: createActionCue({ getCursor: () => getAgentCursor(), speed: () => CUE_SPEED }),
  typingPaceMs: SPEED_PRESETS[CUE_SPEED].msPerWord,
  confirmInteraction: bubble.confirmInteraction.bind(bubble),
});
bubble.skills = [...coreSkills(), ...domSkills(), /* …host skills… */];
```

`domSkills()` returns the `multi_step_ui` skill — the snapshot → act → verify
guidance the DOM tools need. Compose it alongside `coreSkills()` wherever you
set `toolProviders`, so the model gets the guidance for the tools it just
gained.

`docs-embed.ts` passes no `getState`: with none, `query_state` queries `{}`
and returns no matches (`options.getState ?? (() => ({}))` in
`src/tool-provider.ts`, `domTools`).

## What happens at session start

`ToolProvider`s load at session start, and again when `updateConfig` receives
a different `toolProviders` array. `required: true` on the `"dom"` provider means a `load()` failure is a
hard startup error, not a silent degrade.
