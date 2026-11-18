---
"api": minor
"web": minor
---

admin: 🗑️ The widget type setting "Own empty state" (`ownEmptyState`) is gone. No widget type used it. A display that hides empty fields now hides every empty field, also one placed with a widget given only by its id (before, such a field always showed).
dev: 🗑️ Removed: `ownEmptyState` on the widget type (schema, `FieldWidgetType`, config type key) and the web hook `useOwnEmptyStateWidgetTypes`, so a display hiding empty fields no longer asks for the widget type list. `Layout` drops an empty field placement without looking at its widget.
