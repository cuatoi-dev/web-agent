---
"@cuatoi/web-agent-core": minor
"@cuatoi/web-agent-lit": minor
"@cuatoi/web-agent-whisper": minor
---

The speaker button has a volume slider, opened by hovering the mouse on it or by
right-click.

- Core: `AttachmentProvider.contextRange()` returns a `ContextRange` that the button's
  menu shows as a narrow column beside its entries.
- Lit: `<wa-slider>` is a vertical range input. A menu with a range opens on a 300 ms
  hover (mouse only) without taking the focus, the wheel over the button or the menu
  steps the range, and the button loses its tooltip while the menu is open.
- Whisper: the volume is saved per chat under `preferences["voice.volume"]`, the gain
  is `(volume / 100)^2`, and `agentVoice({ volume })` sets the default of a new chat.
