---
"web": patch
---

admin: 🧩 A display widget set on a list field is now used for every item type. Before, a list of strings, files or users always showed its built-in list widget and ignored the configured one. A list without a widget, or with the "Multiple Default Display" widget, looks as before.
admin: 🧩 When the app of a display widget on a list is stopped, removed or unknown, the list shows with its built-in list widget, for example the chips of a list of strings or the user list, and the notice above it.
dev: 🧩 `displayWidgetFor(field, widgetTypeHid)` in `displayWidgets/displayWidgetFor.ts` picks the display widget of a field. `FieldDisplay` uses it.
