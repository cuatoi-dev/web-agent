---
"@cuatoi/web-agent-core": minor
"@cuatoi/web-agent-lit": minor
---

Add `replaceEnd(previous, next)` to `ComposerApi` and implement it in
`@cuatoi/web-agent-lit`. It replaces `previous` at the end of the composer box with
`next`, leaves the box unchanged and returns `false` when the box does not end with
`previous`, appends when `previous` is empty, and preserves focus, caret and selection.
