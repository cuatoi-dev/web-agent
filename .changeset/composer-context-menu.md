---
"@cuatoi/web-agent-core": minor
"@cuatoi/web-agent-lit": minor
"@cuatoi/web-agent-whisper": minor
---

A composer button can have a context menu and a small badge, and can save what the
user chooses with the chat.

- Core: `SessionMeta.preferences` and `session.preferences` with `get` and `set`.
  Attachment providers can implement `attachPreferences`, `contextChoices` and
  `pickContext`, and return `badge` and `badgeLabel` from `view()`. A custom session
  store must keep the new `preferences` field.
- Lit: the context menu opens on right-click, the Menu key, Shift+F10 or a long
  press. `<wa-menu>` draws `checked` and `badge`, and moves with the arrow keys. An
  item with `checked` now has the role `menuitemradio`.
- Whisper: the on or off state of the agent voice is saved with the chat and
  survives a reload. Opening a page or a chat no longer loads the voice model, also
  with `defaultOn: true`. Live no longer changes the saved state.
