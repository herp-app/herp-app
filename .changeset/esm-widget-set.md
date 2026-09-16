---
"api": patch
"web": patch
---

user: 🧩 Apps can provide field widgets as ESM bundles: a `fieldWidgetType` configuration document with a `source` (app, entry, export) registers an input or display widget that the web app loads at runtime and renders like a built-in widget, with the host's React, MUI and form hooks shared through an import map; the widget appears in the designer's chooser, and when the app is not available the field shows a notice and its default widget instead. The `herp-widget` SDK package carries the runtime contract, the build preset and an example.
