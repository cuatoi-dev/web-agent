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

## Change the button while it works

`view()` returns how the button looks now. Call the `subscribe()` listener when it
changes.

| Field | Effect |
|---|---|
| `icon` | Replaces the icon, for example `"stop"` while recording |
| `label` | Replaces the accessible name |
| `disabled` | Disables the button |
| `tooltip` | Sets the button's `title` |
| `element` | Shows your own element in place of the button |

When you return `element`:

- Return the same element on every call. The chat UI then keeps it in place.
- The chat UI sets `id`, `data-attachment-provider`, `aria-label`, `title` and
  `disabled` on it.
- The chat UI adds no click handler. Your element handles the mouse and the
  keyboard itself, and `pick()` is not called.

## Members

`id`, `label`, `icon`, `pick()`, `hasPending()` and `onUserPrompt` are required. The
others are optional.

| Member | Purpose |
|---|---|
| `pick(choiceId?)` | Runs when the user presses the button |
| `choices()` | Opens a menu instead. The chosen entry's `id` goes to `pick()`. |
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
