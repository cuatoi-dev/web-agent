---
title: Built-in chat panel features
---

# Built-in chat panel features

This page describes what `<agent-chat-panel>` shows and does on its own, with
no extra host code. Use it to learn which config keys turn a feature on, and
what your users see. For the public methods and properties, see
[Custom header & panel API](./custom-header-and-public-api.md).

Source paths on this page are relative to the `@cuatoi/web-agent-lit` package root.

## Header

The built-in header shows the session title and a row of controls
(`src/chat-ui/chat-panel.ts`). Set `hideHeader` to remove it.

- **Title.** The panel shows the session title. With no title, it shows
  `agentName`. With no `agentName`, it shows `🤖 <appName> Assistant`, and with
  no `appName`, `🤖 Assistant` (`src/chat-ui/chat-panel.ts`).
- **Rename.** A pencil button next to the title opens an inline editor. You can
  also double-click the title (`src/chat-ui/chat-panel-screens.ts`).
  Press Enter to save or Escape to cancel
  (`src/chat-ui/chat-panel-screens.ts`). A renamed title is marked as
  manual, so automatic titling does not overwrite it.
- **New session and history.** Two buttons create a session and open the
  session history list. The history list switches, deletes, and clears
  sessions, and asks for confirmation first
  (`src/chat-ui/chat-panel-history.ts`).
- **Persistence off.** When `config.persist` is `false`, the panel hides the
  pencil, the new-session button, and the history button, and double-click
  does nothing (`src/chat-ui/chat-panel.ts`).
- **Busy state.** While a turn runs, the header buttons are disabled
  (`src/chat-ui/chat-panel.ts`).

The kebab menu holds these entries (`src/chat-ui/chat-panel.ts`):

| Entry | When it shows | What it does |
|---|---|---|
| Choose model | `models` has two or more entries | Lists each model and its optional icon. Picking one fires `agent-model-select`. Unless you cancel it, the panel calls the session's `setModel()` and keeps the conversation. `selectedModel` overrides which option has a check mark. |
| Configuration | Always | Opens the Settings screen. |
| Custom screens | `screens` has entries | Opens each host-provided `PanelScreen` (`src/chat-ui/chat-panel.ts`). |
| Debug | `debug` is `true` | Opens the Debug screen. |

### Settings screen

The Settings screen has one section, **Visual cue**: a checkbox that shows the
agent cursor while the agent works, and a Slow or Fast speed choice
(`src/chat-ui/chat-panel-screens.ts`). A change updates `cues` on the
live session and calls your `onCuesChange` callback
(`src/chat-ui/chat-panel-screens.ts`).

### Debug screen

The Debug screen has two read-only text areas, each with a **Copy** button
(`src/chat-ui/chat-panel-screens.ts`):

- **Raw conversation & tool calls** — the same text `getDebugLog()` returns.
  It has three sections: the host and agent config as JSON, one line for each
  provider fallback in this page load, and the conversation with every tool
  call's input and outcome (`src/chat-ui/chat-panel-screens.ts`).
- **Available tools** — the tools the session gave the model on its most
  recent turn, read from the session's `availableTools()`
  (`src/chat-ui/chat-panel-screens.ts`). The list is empty before the
  first turn.

## Prompt suggestions

Set `suggestions` to a list of `ChatSuggestion` objects to show up to 3 buttons
on an empty session. Each entry has a `label` (the button text) and an optional
`prompt` (the text sent on click). When `prompt` is absent or blank, the panel
sends the label (`src/chat-ui/chat-panel-suggestions.ts`).

- The buttons appear only when the session has no messages, no turn is
  running, the input box is empty (a space counts as text) and no attachment
  provider is busy. A provider is busy while it holds an attachment, while its
  `view().active` is true, or while its slot shows content, such as a
  dictation error. A slot counts only when its root has `data-attachment-slot`.
  The buttons come back in the same place when all of this is true again, so
  they never move when the input box grows.
- A click sends the text at once through the same path as a typed message, so a
  suggestion such as `/compact` runs as a command. The buttons then disappear
  because the session is no longer empty.
- A list longer than 3 shows the first 3 entries. An entry with a blank label
  is skipped.
- Setting `suggestions` to a new list updates the view at once. Setting `[]` or
  `undefined` removes the buttons.

## Message window

The panel does not keep the whole conversation in the DOM. It renders only the
newest part of it, called the message window
(`src/chat-ui/chat-panel-window.ts`).

- **Size.** Set `config.messageWindow` to the number of rows to keep. The
  default is 200 (`src/chat-ui/chat-panel-window.ts`). A message
  bubble is one row, and each tool step inside it is one more row
  (`src/chat-ui/chat-panel-window.ts`).
- **Turn boundaries.** A window always starts at a user message, so a turn is
  never cut in half. A window can hold more rows than the size when the cut
  falls inside a turn (`src/chat-ui/chat-panel-window.ts`).
- **Scroll up to load more.** When you scroll to within 80 px of the top and
  older messages exist, the panel shows a three-dot loader at the top and adds
  the previous window above. Your reading position stays in place
  (`src/chat-ui/chat-panel-window.ts`).
- **Scroll back down to trim.** When you reach the bottom again, the panel
  trims back to the newest window. While you are away from the bottom, new
  messages never remove rows (`src/chat-ui/chat-panel-window.ts`).

### Scroll-to-bottom button

When the message list is more than 30 px away from the bottom, a round arrow
button appears in its own row under the message list. At the bottom, and in a
chat with no messages, the row takes no space
(`src/chat-ui/chat-panel-window.ts`, `src/chat-ui/chat-panel.ts`).
Its accessible name is "Scroll to newest messages". Select it to jump to the
newest message (`src/chat-ui/chat-panel.ts`). The button carries
the class `wa-jump-btn`, which you can use as a selector with any UI registry.

## Status notices

The panel shows turn status as one notice line below the messages, with the
class `wa-notice` (`src/chat-ui/chat-panel-window.ts`). At most one of
the first four kinds shows at a time, in this order of precedence
(`src/chat-ui/chat-panel-window.ts`):

| Notice | When it shows | Actions | Screen reader role |
|---|---|---|---|
| Retrying | A turn is running and core is retrying the model call. One dot fills for each attempt. | None | `status` |
| Failed turn | The newest turn failed. | **Retry** if the failure is retryable, and **Dismiss** | `alert` |
| Empty reply | The newest turn finished, but the model sent no content. This is not a failure. | **Retry** if retryable. No Dismiss. | `status` |
| Error | The session has an error, for example a provider that is not available, or a slash command that cannot run. | **Dismiss** | `alert` |
| Warning | The panel has a message for you and the host set no `notify` callback. It can show next to any notice above. | **Dismiss** | `status` |

The retrying notice becomes the failed-turn notice in the same element, so the
transcript does not move when the retries run out.

The panel reads the failed and empty-reply markers from the newest message only
(`src/chat-ui/chat-panel-window.ts`). So the notice clears on its own when
the next turn starts. Dismiss hides a failed turn until the page reloads
(`src/chat-ui/chat-panel-fields.ts`).

## Events and notifications

The panel dispatches three events. Each bubbles and crosses shadow boundaries
(`composed: true`).

| Event | `detail` | When |
|---|---|---|
| `agent-running-change` | `{ running: boolean }` | The panel becomes busy or idle. Busy means a turn is running or a compaction is in progress (`src/chat-ui/chat-panel-session.ts`). `<web-agent-bubble>` uses it to show its Stop button. |
| `agent-toast` | `{ message: string; type: "error" \| "info" }` | The panel has a message for you, such as an attachment hint, and you did not set `notify` (`src/chat-ui/chat-panel-session.ts`). |
| `agent-model-select` | `{ id: string }` | The user picks a model from the kebab menu. The event is cancelable: call `preventDefault()` to stop the panel switching the session model. See [Choose a model from the host](./embedding.md#choose-a-model-from-the-host). |

If you set `notify`, the panel calls it instead. It then dispatches no
`agent-toast` event and shows no warning notice.

## Composer buttons

The row under the input shows one button for each attachment provider, on the left
(`src/chat-ui/chat-panel-elements.ts`).

- The image button shows unless `imageInput` is `false`.
- Set `attachmentProviders` to add more. Other packages supply some, such as the
  microphone button in `@cuatoi/web-agent-whisper`.
- A provider can change its button while it works, write text into the input, or
  show a preview above it.

### Provider slots

The `slot()` element of each attachment provider shows inside the input box,
above the text field: the dictation status, image previews, picked elements,
attached folders and the extension's "Watch me" steps. A slot that shows
nothing takes no space (`src/chat-ui/chat-panel-composer-css.ts`).

## Composer indicators

The composer row can show up to three small indicators, left of the Send
button (`src/chat-ui/chat-panel.ts`). Each is a separate element that
the package exports.

### Todo indicator — `<agent-todo-indicator>`

Shows when `config.todo.enabled` is `true` and the session has at least one
todo item (`src/chat-ui/chat-panel-session.ts`,
`src/chat-ui/chat-panel.ts`). With no items, the indicator is absent.

- The badge shows how many items are not done. When all items are done, it
  shows a check mark (`src/chat-ui/todo-indicator.ts`).
- Hover over it or focus it with the keyboard to open a list of every item.
  Escape closes the list. Each item's status reads by shape: an empty ring for
  pending, a half-filled ring for in progress, and a filled circle with a tick
  for done (`src/chat-ui/todo-indicator.ts`).
- The list is never taller than half the panel
  (`src/chat-ui/todo-indicator.ts`).

### Schedule clock — `<agent-schedule-clock>`

Shows when `config.scheduler.enabled` is `true` and at least one schedule or
reminder is pending (`src/chat-ui/chat-panel-session.ts`,
`src/chat-ui/chat-panel.ts`). The badge shows the total. The tooltip
and accessible name read, for example, "2 schedules, 1 reminder. Use
/schedule-list to see or cancel them." The package exports that text builder
as `scheduleSummary()` (`src/chat-ui/schedule-clock.ts`).

### Context gauge — `<agent-context-gauge>`

Always shows. It is a ring that fills as the conversation uses the model's
context window (`src/chat-ui/chat-panel.ts`).

- The ring turns red at `config.context.autoCompactPercent` (default `0.75`),
  and amber from 15 points below that
  (`src/chat-ui/context-gauge.ts`).
- Select it, or press Enter or Space on it, to compact the conversation. It is
  disabled while a turn runs, while a compaction runs, and when the session
  reports it cannot compact. A disabled gauge has a dashed track, not a dimmed
  one (`src/chat-ui/chat-panel.ts`, `src/chat-ui/context-gauge.ts`).
- The ring spins while a compaction runs.

## Tool steps in the transcript

Each tool call shows as a step row inside the assistant message
(`src/chat-ui/message-view.ts`). Rows stay one line with an ellipsis
unless the tool's `phraseWraps` returns `true` or the result is a saved-output
path.

A step row appears as soon as the model asks for the tool, together with the text
the model wrote before it. While the step runs, each call shows as a pill:

- "waiting" — a hollow circle. The call has not started.
- "running" — a turning ring with one open side. With reduced motion the ring
  does not turn, and its shape still differs from "waiting".

When a call finishes, the same row shows the finished line. The row element stays
the same. If the turn was stopped before the call finished, the row skips any
custom `renderer` and shows its running text without a trailing ellipsis, followed
by ` · stopped` (for example, "Whiskers is waiting · stopped"). If a call fails
and has neither its own `phrase` nor a built-in phrase that words the failure
(`click`, `fill`, `select_option`, `see` and `todo_write` always do; `load_skill`,
`create_skill` and `todo_read` do for the failure texts they know), the row shows
its running text without a trailing ellipsis, followed by ` · failed` (for example,
"Whiskers is drawing a chart · failed" or "Whiskers is using my_tool · failed").
A tool's `renderer` still runs for a failed call. Both rules also apply to saved
chats. A tool that returns a UI block shows a pill while it runs, then the
block. A call to an unknown tool shows no row. A tool's `icon` replaces the gear.

The line text comes from four
sources, in this order:

1. The tool's own `renderer`, when you set one on a `tools` entry and the call
   has finished.
2. The tool's own `phrase` or `inProgressPhrase`, when set on a `tools` or
   `toolProviders` entry (`src/chat-ui/tool-phrases.ts`).
3. A built-in phrase for known tools, such as "Agent set a 3-step plan" for
   `todo_write` or "Agent checked the time" for `get_time`
   (`src/chat-ui/tool-phrases.ts`). A running call shows a present-tense
   phrase, such as "Agent is updating its plan…"
   (`src/chat-ui/tool-phrases.ts`).
4. For any other tool, "Agent used the tool `<name>`" (or "Agent is using
   `<name>`…" while running, `src/chat-ui/tool-phrases.ts`).

The phrases use `agentShortName` in place of "Agent" when you set it.

Built-in phrases exist for the DOM tools, the data tools, the skill tools
(`search_skills`, `load_skill`, `create_skill`), `show_generative_ui`,
`show_chart`, the scheduler tools (`set_schedule`, `list_schedules`,
`cancel_schedule`), `get_time`, and the todo tools (`todo_write`, `todo_read`).

A context compaction shows as its own step. While it runs, or when it was
cancelled or failed, the line reads "Agent compacts its context" with a
` · running`, ` · cancelled` or ` · failed` suffix. When it finishes, a card
shows the duration and the message, token and tool-call counts before and
after (`src/chat-ui/message-view.ts`,
`src/chat-ui/tool-phrases.ts`).
