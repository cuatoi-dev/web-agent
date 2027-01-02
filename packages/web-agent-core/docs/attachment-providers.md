---
title: Composer buttons (attachment providers)
---

# Composer buttons (attachment providers)

An attachment provider adds a button to the row under the chat input. Use one to
attach something to the next message, or to write text into the input. The image
button, the page picker in `@cuatoi/web-agent-dom` and the microphone button in
`@cuatoi/web-agent-whisper` are all attachment providers.

Core defines the interface. The chat UI, such as `@cuatoi/web-agent-lit`, draws the
button. Source paths on this page are relative to the `@cuatoi/web-agent-core`
package root.

## Add a provider

Set `attachmentProviders` on the panel. The panel adds your providers after its
built-in ones:

```ts
panel.attachmentProviders = [myProvider];
```

## Write text into the input

A provider with `attachComposer()` receives a `ComposerApi` when the chat UI mounts
it. This provider adds the date to the input:

```ts
import type { AttachmentProvider, ComposerApi } from "@cuatoi/web-agent-core";

let composer: ComposerApi | undefined;

export const dateButton: AttachmentProvider = {
  id: "insert-date",
  icon: "edit",
  label: "Insert today's date",
  attachComposer: (api) => { composer = api; },
  pick: () => composer?.insertText(new Date().toLocaleDateString()),
  hasPending: () => false,
  onUserPrompt: () => undefined,
};
```

`insertText(text)` does the following:

- It replaces the selected text, or inserts at the caret.
- It adds one space first if the text before the caret does not end in a space.
- It puts the caret after the new text and moves the focus to the input.

It does not send the message.

Four more functions are on the same `ComposerApi`:

- `getText()` returns the text in the input now.
- `appendText(text)` adds `text` to the end of the input. It adds one space
  first when the input is not empty and does not end in whitespace. It keeps
  the caret and the selection where they were and does not move the focus.
  When the input is focused and the caret was at the end, the caret moves to
  the new end.
- `replaceEnd(previous, next)` replaces `previous` at the end of the input with
  `next`. It changes nothing and returns `false` when the input does not end
  with `previous`. An empty `previous` appends, as `appendText` does. It keeps
  the caret, selection and focus as `appendText` does.
- `submit()` does the same thing as the Send button. It starts a turn when the
  agent is idle and queues the message when the agent is busy. It does nothing
  when the input is empty and no provider has pending data.

## Hidden prompt text

`onUserPrompt` can add text that only the model sees. Add the text as a normal
`parts` entry and list the same string under `HIDDEN_PROMPT_TEXT_KEY` in `meta`:

```ts
import { HIDDEN_PROMPT_TEXT_KEY } from "@cuatoi/web-agent-core";

onUserPrompt: ({ parts }) => ({
  parts: [...parts, { type: "text", text: "Answer in French" }],
  meta: { [HIDDEN_PROMPT_TEXT_KEY]: "Answer in French" },
}),
```

Core sends the hidden text to the model, and removes it from the queued-message
row, from Edit and from the transcript. Put the hidden text after the user's
own parts, as in the example: core looks for it at the end first. When no handler sets
`userDisplayText`, core derives it by removing the hidden text from the final
text. `readHiddenPromptText(meta)` reads the list, `mergePromptMeta(a, b)` joins
two `meta` objects and concatenates their hidden-text lists, and
`stripHiddenPromptText(text, hidden)` removes each hidden entry and the newline
core added.

## Change the button while it works

`view()` returns how the button looks now. Call the `subscribe()` listener when it
changes.

| Field | Effect |
|---|---|
| `icon` | Replaces the icon, for example `"stop"` while recording |
| `label` | Replaces the accessible name |
| `disabled` | Disables the button |
| `tooltip` | Sets the button's `title` |
| `active` | `true` while the provider is recording or working in the input box |
| `badge` | Shows up to 3 characters over the lower right corner of the button, for example `"VI"` |
| `badgeLabel` | The text a screen reader gets for the badge, for example `"Vietnamese"`. Default: the badge text. The button's name is then "Dictate, Vietnamese". |
| `element` | Shows your own element in place of the button |

When you return `element`:

- Return the same element on every call. The chat UI then keeps it in place.
- The chat UI sets `id`, `data-attachment-provider`, `aria-label`, `title` and
  `disabled` on it.
- The chat UI adds no click handler. Your element handles the mouse and the
  keyboard itself, and `pick()` is not called.

## Add a context menu and save the choice

`contextChoices()` gives the button a second menu. It opens on right-click, the
Menu key, Shift+F10, or a touch held for 500 ms. A normal click still calls
`pick()`. When the list is empty, the browser shows its own menu.

`attachPreferences()` receives a `SessionPreferences` object. It reads and writes
values of the active chat:

```ts
import type { AttachmentProvider, SessionPreferences } from "@cuatoi/web-agent-core";

const units = [
  { id: "metric", label: "Metric", badge: "cm" },
  { id: "imperial", label: "Imperial", badge: "in" },
];
let prefs: SessionPreferences | undefined;
let redraw = () => {};
const current = () => units.find((u) => u.id === prefs?.get("units.system")) ?? units[0];

export const unitsButton: AttachmentProvider = {
  id: "units",
  icon: "edit",
  label: "Units",
  attachPreferences: (p) => { prefs = p; },
  subscribe: (listener) => { redraw = listener; return () => { redraw = () => {}; }; },
  onSessionChange: () => redraw(),
  view: () => ({ badge: current().badge, badgeLabel: current().label }),
  contextChoices: () => units.map((u) => ({ ...u, checked: u === current() })),
  pickContext: (id) => { prefs?.set("units.system", id); redraw(); },
  pick: () => {},
  hasPending: () => false,
  onUserPrompt: () => undefined,
};
```

- `get(key)` returns `undefined` when the chat has no value.
- `set(key, value)` stores a plain JSON value. `undefined` removes the key.
- Start each key with the name of your provider, so that two providers do not use
  the same key.
- The values are saved in `SessionMeta.preferences`. See
  [Session backend](./session-backend.md).
- A value set before the first chat is ready goes into that chat.

## Add a range

`contextRange()` shows a narrow column beside the entries of the context menu: a
label, a number, a vertical slider and an icon. The user drags the slider or turns
the mouse wheel over the button or the menu. A button with a range also opens its
menu when the mouse rests on it for 300 ms. With no entries, the menu shows only the
column.

```ts
let level = 80;
const volumeButton: AttachmentProvider = {
  id: "volume",
  icon: "volume_up",
  label: "Volume",
  contextRange: () => ({
    label: "Volume",
    icon: "volume_up",
    value: level,
    min: 0,
    max: 100,
    step: 5,
    format: (v) => `${v} %`,
    set: (v, done) => {
      level = v;
      if (done) prefs?.set("volume.level", v);
    },
  }),
  pick: () => {},
  hasPending: () => false,
  onUserPrompt: () => undefined,
};
```

- `set(value, done)` runs at once for every step. `done` is `true` when the user ends
  the drag, presses a key, or 300 ms after the last wheel step: save the value then.
- The column shows `format(value)`, else the rounded value, and the icon named by
  `icon` below the slider.

## Members

`id`, `label`, `icon`, `pick()`, `hasPending()` and `onUserPrompt` are required. The
others are optional.

| Member | Purpose |
|---|---|
| `pick(choiceId?)` | Runs when the user presses the button |
| `choices()` | Opens a menu instead. The chosen entry's `id` goes to `pick()`. |
| `contextChoices()` | The entries of the context menu. Each has `id` and `label`, and can have `badge` and `checked`. |
| `pickContext(id)` | Runs when the user chooses an entry of the context menu |
| `contextRange()` | A range shown as a column beside the context menu entries, with or without entries. It also makes the button open its menu on hover. |
| `attachPreferences(prefs)` | Receives the preferences of the active chat, once, before the first `onSessionChange` |
| `hasPending()` | `true` while there is data for the next message |
| `onUserPrompt` | Adds that data to the message, then clears it |
| `slot()` | An element to show inside the input box, above the text field, such as a preview. Set `data-attachment-slot="<provider id>"` on its root and the panel hides it while it shows nothing (every direct child other than `<style>` and `<input>` is empty). A root without that attribute is always shown. |
| `subscribe(listener)` | Lets the provider ask for a redraw. Returns a function that stops it. |
| `onSessionChange(sessionId)` | Called when the active chat changes: at start, on a new chat, on a switch, and once with the current chat when the provider is added later. |
| `onPaste`, `onDragOver`, `onDrop` | Handle input events. Return `true` if you used the event. |
| `restorePending(parts)` | Takes back the data of a queued message the user edits |
| `dispose()` | Releases resources when the session ends |

The full types are in `src/attachments/types.ts`.

## Cross-links

- [Image support](./image-support.md) — the built-in image provider
- [Configuration](./configuration.md) — `attachmentProviders` in the session config
