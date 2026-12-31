---
"@cuatoi/web-agent-charting": patch
---

Bar and horizontal bar charts now start their value axis at zero by default, so
every bar is visible and its length matches its value. This covers static chart
configs, grouped and stacked bars, and mixed charts where a bar shares an axis
with a line. An axis that sets `beginAtZero`, `min`, or `suggestedMin`, a
non-linear axis, and finance charts do not change.
