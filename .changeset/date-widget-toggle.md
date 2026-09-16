---
"api": patch
"web": patch
---

user: 📅 Dates switch between the exact timestamp and "5 minutes ago" with a click; the other form stays in the tooltip. The choice is remembered per place — a date widget, a timeline — so switching one never changes another. The date display widget got a "Default display" option (absolute or relative); the separate relative widget is legacy and renders through the same component.
dev: `FieldWidgetType.6a0000000000000000000088` (Relative Date) is legacy — configure `DisplayDateDefault` with `defaultMode: relative` instead; the his configs and the comment system widget are moved. Inside a table row the click stays with the date (propagation stopped).
