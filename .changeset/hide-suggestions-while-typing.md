---
"@cuatoi/web-agent-lit": minor
---

Hide prompt suggestions while the input box has text (including a space) or while an
attachment provider is busy (pending data, `view().active`, or a slot root with
`data-attachment-slot` showing content, such as a dictation error). The suggestions
return in the same place when the box is empty and idle again, so they do not move
when the input box grows. Also export `slotShowsContent`.
