---
"@cuatoi/web-agent-charting": minor
---

Fill missing dataset colors from a readable 8-color palette so charts drawn
without colors stay visible in light and dark themes. Slice colors repeat past
8 slices and the last slice stays distinct from the first when the count leaves
a remainder of 1. Add `fillDefaultColours` and `sliceColour`, and disable the
radar tick label backdrop so radar tick numbers are readable in dark themes.
